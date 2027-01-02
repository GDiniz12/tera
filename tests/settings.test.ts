import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../src/main/store'
import { SecretStore, type SafeStorageLike } from '../src/main/secrets'
import { listFiles, matchesIgnoredPattern, searchFiles } from '../src/main/files'
import { Terminals } from '../src/main/terminal'
import {
  DEFAULT_SETTINGS,
  SETTINGS_TABS,
  filterSettingsTabs,
  normalizeSettings,
} from '../src/shared/settings'
import { schemas } from '../src/shared/validation'
import { evaluateCommandPermission } from '../src/shared/permissions'
import { composePlatformInstructions, PLATFORM_INSTRUCTIONS } from '../src/main/providers/adapters'
import {
  defaultModelSelection,
  filterVisibleProviders,
} from '../src/renderer/src/lib/model-catalog'
import type { ProviderInfo } from '../src/shared/types'

function makeFakeSafeStorage(available = true): SafeStorageLike {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plainText: string) =>
      Buffer.from(`enc:${Buffer.from(plainText, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (encrypted: Buffer) => {
      const text = encrypted.toString('utf8')
      if (!text.startsWith('enc:')) throw new Error('corrupted')
      return Buffer.from(text.slice(4), 'base64').toString('utf8')
    },
  }
}

describe('Settings normalization, persistence and validation', () => {
  it('migrates legacy 6-field settings from SQLite preserving defaults and speech sync', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tera-settings-'))
    const dbPath = join(dir, 'terabyte.sqlite')
    try {
      const store = new Store(dbPath)
      store.close()

      const rawDb = new DatabaseSync(dbPath)
      rawDb
        .prepare("INSERT OR REPLACE INTO preferences (id,data) VALUES ('settings',?)")
        .run(
          JSON.stringify({
            codexPath: 'C:\\tools\\codex.exe',
            antigravityPath: '',
            opencodePath: '',
            claudePath: '',
            localBaseUrl: 'http://127.0.0.1:11434',
            speechModel: 'small',
          }),
        )
      rawDb.close()

      const reopened = new Store(dbPath)
      const loaded = reopened.settings()
      expect(loaded.codexPath).toBe('C:\\tools\\codex.exe')
      expect(loaded.localBaseUrl).toBe('http://127.0.0.1:11434')
      expect(loaded.speechModel).toBe('small')
      expect(loaded.speech?.model).toBe('small')
      expect(loaded.general?.restoreSession).toBe(true)
      expect(loaded.agents?.defaultAutonomy).toBe('approve')
      expect(loaded.editor?.tabSize).toBe(2)
      expect(loaded.terminal?.scrollback).toBe(5000)
      expect(loaded.git?.createPrAsDraft).toBe(true)
      expect(loaded.notifications?.inAppToasts).toBe(true)

      reopened.saveSettings({
        ...loaded,
        editor: { ...loaded.editor!, fontSize: 16, minimap: true },
        speech: { ...loaded.speech!, model: 'turbo', language: 'en' },
      })
      const updated = reopened.settings()
      expect(updated.editor?.fontSize).toBe(16)
      expect(updated.editor?.minimap).toBe(true)
      expect(updated.speech?.model).toBe('turbo')
      expect(updated.speechModel).toBe('turbo')
      expect(updated.speech?.language).toBe('en')
      reopened.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('clamps out-of-range numeric settings and deduplicates string lists', () => {
    const normalized = normalizeSettings({
      editor: {
        fontSize: 99,
        lineHeight: 5,
        ignoredPatterns: ['  node_modules ', 'dist', 'node_modules', ''],
      },
      terminal: { scrollback: 999_999, lineHeight: 4.5 },
      providers: { quotaRefreshSeconds: 2, hiddenProviders: ['codex', 'codex'] },
    })
    expect(normalized.editor?.fontSize).toBe(24)
    expect(normalized.editor?.lineHeight).toBe(14)
    expect(normalized.editor?.ignoredPatterns).toEqual(['node_modules', 'dist'])
    expect(normalized.terminal?.scrollback).toBe(50_000)
    expect(normalized.terminal?.lineHeight).toBe(2)
    expect(normalized.providers?.quotaRefreshSeconds).toBe(15)
    expect(normalized.providers?.hiddenProviders).toEqual(['codex'])
  })

  it('validates settings and new IPC payloads via Zod schemas', () => {
    expect(() => schemas.settings.parse(DEFAULT_SETTINGS)).not.toThrow()
    expect(() =>
      schemas.settings.parse({
        ...DEFAULT_SETTINGS,
        localBaseUrl: 'ftp://invalid-host',
      }),
    ).toThrow()
    expect(() =>
      schemas.settings.parse({
        ...DEFAULT_SETTINGS,
        editor: { ...DEFAULT_SETTINGS.editor!, fontSize: 50 },
      }),
    ).toThrow()
    expect(schemas.setLocalApiKey.parse({ apiKey: '  sk-test  ' })).toEqual({ apiKey: 'sk-test' })
    expect(schemas.setLocalApiKey.parse({ apiKey: null })).toEqual({ apiKey: null })
    expect(schemas.pickExecutable.parse({ title: 'Selecionar git' })).toEqual({
      title: 'Selecionar git',
    })
  })

  it('filters all 9 settings tabs by label, description and keywords', () => {
    expect(SETTINGS_TABS).toHaveLength(9)
    expect(filterSettingsTabs('')).toHaveLength(9)
    expect(filterSettingsTabs('whisper').map((t) => t.id)).toEqual(['speech'])
    expect(filterSettingsTabs('monaco minimapa').map((t) => t.id)).toEqual(['editor'])
    expect(filterSettingsTabs('backup sqlite').map((t) => t.id)).toEqual(['data'])
    expect(filterSettingsTabs('inexistente-xyz')).toEqual([])
  })
})

describe('SecretStore (safeStorage + env fallback)', () => {
  it('stores local API key encrypted on disk, never in plaintext, and falls back to env', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tera-secrets-'))
    try {
      const env: NodeJS.ProcessEnv = { TERA_LOCAL_API_KEY: 'env-secret-key' }
      const secrets = new SecretStore(dir, makeFakeSafeStorage(true), env)

      expect(await secrets.status()).toEqual({
        configured: true,
        source: 'env',
        encryptionAvailable: true,
      })
      expect(await secrets.getLocalApiKey()).toBe('env-secret-key')

      const savedStatus = await secrets.setLocalApiKey('my-super-secret-token')
      expect(savedStatus).toEqual({
        configured: true,
        source: 'safeStorage',
        encryptionAvailable: true,
      })
      expect(await secrets.getLocalApiKey()).toBe('my-super-secret-token')

      const rawFile = readFileSync(join(dir, 'secrets', 'local-api-key.enc'), 'utf8')
      expect(rawFile).not.toContain('my-super-secret-token')

      const clearedStatus = await secrets.setLocalApiKey(null)
      expect(clearedStatus).toEqual({
        configured: true,
        source: 'env',
        encryptionAvailable: true,
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects saving when OS encryption is unavailable', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tera-secrets-noenc-'))
    try {
      const secrets = new SecretStore(dir, makeFakeSafeStorage(false), {})
      expect(await secrets.status()).toEqual({
        configured: false,
        source: 'none',
        encryptionAvailable: false,
      })
      await expect(secrets.setLocalApiKey('token')).rejects.toThrow(/criptografado/i)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('Fase 2 — Permissions, global instructions and model selection defaults', () => {
  it('enforces blockedCommands over both autonomous mode and allowedCommands', () => {
    expect(
      evaluateCommandPermission('git push origin main', 'autonomous', ['git push'], ['git push']),
    ).toEqual({
      decision: 'require_approval',
      matchedBlocked: 'git push',
    })

    expect(
      evaluateCommandPermission('pnpm test --watch', 'autonomous', [], ['git push']),
    ).toEqual({
      decision: 'allow_autonomous',
    })

    expect(
      evaluateCommandPermission('pnpm test --watch', 'approve', ['pnpm test'], ['git push']),
    ).toEqual({
      decision: 'allow_remembered',
      matchedAllowed: 'pnpm test',
    })

    expect(
      evaluateCommandPermission('rm -rf dist', 'approve', ['pnpm test'], []),
    ).toEqual({
      decision: 'require_approval',
    })
  })

  it('composes global user instructions without replacing platform instructions', () => {
    expect(composePlatformInstructions('')).toBe(PLATFORM_INSTRUCTIONS)
    expect(composePlatformInstructions('   ')).toBe(PLATFORM_INSTRUCTIONS)
    const composed = composePlatformInstructions('Prefira funções puras.')
    expect(composed.startsWith(PLATFORM_INSTRUCTIONS)).toBe(true)
    expect(composed).toContain('Prefira funções puras.')
  })

  it('applies defaultProvider/defaultModel/defaultEffort and respects hiddenProviders', () => {
    const providers: ProviderInfo[] = [
      {
        provider: 'antigravity',
        available: true,
        connected: true,
        version: '1.0',
        path: 'ag',
        models: [{ id: 'gemini-pro', name: 'Gemini Pro' }],
      },
      {
        provider: 'codex',
        available: true,
        connected: true,
        version: '1.0',
        path: 'codex',
        models: [{ id: 'gpt-5', name: 'GPT-5', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }],
      },
    ]

    expect(filterVisibleProviders(providers, ['antigravity']).map((p) => p.provider)).toEqual([
      'codex',
    ])

    expect(
      defaultModelSelection(providers, {
        defaultProvider: 'codex',
        defaultModel: 'gpt-5',
        defaultEffort: 'high',
      }),
    ).toEqual({
      provider: 'codex',
      model: 'gpt-5',
      effort: 'high',
    })

    // Falls back to visible provider when preferred provider is hidden
    expect(
      defaultModelSelection(providers, {
        defaultProvider: 'codex',
        defaultModel: 'gpt-5',
        hiddenProviders: ['codex'],
      }),
    ).toEqual({
      provider: 'antigravity',
      model: 'gemini-pro',
      effort: undefined,
    })
  })
})

describe('Fase 3 — Editor ignored patterns and Terminal default profile', () => {
  it('filters files by exact and wildcard patterns while always hiding .git', async () => {
    expect(matchesIgnoredPattern('debug.log', ['*.log'])).toBe(true)
    expect(matchesIgnoredPattern('index.ts', ['*.log', 'dist'])).toBe(false)

    const dir = mkdtempSync(join(tmpdir(), 'tera-files-ignore-'))
    try {
      mkdirSync(join(dir, '.git'))
      mkdirSync(join(dir, 'coverage'))
      mkdirSync(join(dir, 'src'))
      writeFileSync(join(dir, 'app.log'), 'log')
      writeFileSync(join(dir, 'src', 'index.ts'), 'export {}')
      writeFileSync(join(dir, 'coverage', 'index.ts'), 'export {}')

      // Even with empty ignoredPatterns, .git is never listed
      const allEntries = await listFiles(dir, '', [])
      expect(allEntries.map((e) => e.name)).not.toContain('.git')
      expect(allEntries.map((e) => e.name)).toContain('coverage')
      expect(allEntries.map((e) => e.name)).toContain('app.log')

      // With custom ignoredPatterns, matching files/dirs are excluded from list and search
      const filtered = await listFiles(dir, '', ['coverage', '*.log'])
      expect(filtered.map((e) => e.name)).toEqual(['src'])

      const searched = await searchFiles(dir, 'index', ['coverage', '*.log'])
      expect(searched.map((e) => e.path.replace(/\\/g, '/'))).toEqual(['src/index.ts'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('marks preferred terminal profile as default when detected', async () => {
    const terminals = new Terminals(() => {})
    const baseProfiles = await terminals.profiles()
    expect(baseProfiles.length).toBeGreaterThan(0)
    const target = baseProfiles[baseProfiles.length - 1]
    const preferred = await terminals.profiles(target.id)
    expect(preferred.find((p) => p.id === target.id)?.isDefault).toBe(true)
    expect(preferred.filter((p) => p.isDefault)).toHaveLength(1)
  })
})
