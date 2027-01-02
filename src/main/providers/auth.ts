import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import type { ModelOption, Provider } from '../../shared/types'
import { JsonRpc } from './rpc'
import { inspectCommand, resolveCommand, type Command } from './process'
import { spawnCommand } from './process'
import { normalizeModels } from './models'
import { CLAUDE_MODELS } from './claude'
import { discoverLocalProvider } from './local'

const exec = promisify(execFile)

async function runCliCapture(
  command: Command,
  args: string[],
  timeout = 20000,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await exec(command.executable, [...command.args, ...args], {
      windowsHide: true,
      timeout,
      maxBuffer: 1_000_000,
    })
    return { stdout, stderr, exitCode: 0 }
  } catch (error: any) {
    return {
      stdout: typeof error?.stdout === 'string' ? error.stdout : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr : '',
      exitCode: typeof error?.code === 'number' ? error.code : 1,
    }
  }
}

export function parseOpenCodeModelsOutput(output: string): ModelOption[] {
  const raw: { id: string; name: string }[] = []
  const trimmed = output.trim()
  if (!trimmed) return []
  try {
    const parsed = JSON.parse(trimmed)
    if (Array.isArray(parsed)) {
      return normalizeModels(parsed)
    }
  } catch {
    /* Parse line-based `opencode models` output. */
  }
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean || clean.startsWith('#') || /\s/.test(clean)) continue
    if (!clean.includes('/') && !/^[a-zA-Z0-9._:-]+$/.test(clean)) continue
    raw.push({ id: clean, name: clean })
  }
  return normalizeModels(raw)
}

export async function client(
  provider: Provider,
  configured: string,
  cwd?: string,
): Promise<JsonRpc> {
  const command = await resolveCommand(provider, configured)
  const workingDir = cwd || app?.getPath?.('userData') || tmpdir()
  const rpc = new JsonRpc(
    spawnCommand(command, provider === 'codex' ? ['app-server'] : ['acp'], workingDir),
  )
  const params =
    provider === 'codex'
      ? { clientInfo: { name: 'terabyte', title: 'Tera', version: '0.1.0' }, capabilities: {} }
      : {
          protocolVersion: 1,
          clientInfo: { name: 'terabyte', version: '0.1.0' },
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
        }
  try {
    const init = await rpc.request('initialize', params)
    if (provider === 'codex') rpc.notify('initialized')
    ;(rpc as JsonRpc & { authMethods?: Array<{ id: string; name: string }> }).authMethods =
      init.authMethods ?? []
    return rpc
  } catch (error) {
    rpc.close()
    throw error
  }
}

export async function providerAuthStatus(
  provider: Provider,
  configured: string,
  cwd?: string,
): Promise<{ connected: boolean; accountLabel?: string; models: ModelOption[] }> {
  if (provider === 'local') {
    const discovery = await discoverLocalProvider(configured)
    return {
      connected: discovery.connected,
      accountLabel: discovery.accountLabel,
      models: discovery.models,
    }
  }

  if (provider === 'claude') {
    const command = await resolveCommand(provider, configured)
    const { stdout } = await runCliCapture(command, ['auth', 'status', '--json'], 15000)
    try {
      const parsed = JSON.parse(stdout.trim())
      const connected = Boolean(parsed?.loggedIn)
      if (!connected) return { connected: false, models: [] }
      const accountLabel =
        (typeof parsed.email === 'string' && parsed.email) ||
        (typeof parsed.orgName === 'string' && parsed.orgName) ||
        (typeof parsed.authMethod === 'string' && parsed.authMethod !== 'none'
          ? parsed.authMethod
          : undefined)
      return {
        connected: true,
        accountLabel,
        models: CLAUDE_MODELS,
      }
    } catch {
      return { connected: false, models: [] }
    }
  }

  const workingDir = cwd || app?.getPath?.('userData') || tmpdir()
  const rpc = await client(provider, configured, workingDir)
  try {
    if (provider === 'codex') {
      const result = await rpc.request('account/read', { refreshToken: false })
      const connected = Boolean(result.account) || result.requiresOpenaiAuth === false
      const accountLabel =
        result.account?.email ?? (result.account?.type === 'chatgpt' ? 'ChatGPT' : undefined)
      if (!connected) return { connected: false, models: [] }
      const listed = await rpc.request('model/list', {}, 15000).catch(() => ({ data: [] }))
      return {
        connected: true,
        accountLabel,
        models: normalizeModels(listed.data ?? []),
      }
    }
    try {
      const session = await rpc.request('session/new', { cwd: workingDir, mcpServers: [] }, 15000)
      let models = normalizeModels(session.models?.availableModels ?? [])
      if (provider === 'opencode' && models.length === 0) {
        const command = await resolveCommand(provider, configured)
        const listed = await inspectCommand(command, ['models']).catch(() => '')
        models = parseOpenCodeModelsOutput(listed)
      }
      const accountLabel =
        typeof session._meta?.antigravity?.tier?.name === 'string'
          ? session._meta.antigravity.tier.name
          : provider === 'opencode'
            ? 'OpenCode CLI'
            : undefined
      return {
        connected: true,
        accountLabel,
        models,
      }
    } catch {
      return { connected: false, models: [] }
    }
  } finally {
    rpc.close()
  }
}

export async function connectProvider(provider: Provider, configured: string): Promise<void> {
  if (provider === 'local') {
    const discovery = await discoverLocalProvider(configured)
    if (!discovery.available) {
      throw new Error(discovery.error || 'Servidor de modelos locais não encontrado.')
    }
    if (!discovery.connected) {
      throw new Error(discovery.error || 'Servidor encontrado, mas sem modelos disponíveis.')
    }
    return
  }

  if (provider === 'claude') {
    const command = await resolveCommand(provider, configured)
    const result = await runCliCapture(command, ['auth', 'login'], 180000)
    const status = await providerAuthStatus(provider, configured)
    if (!status.connected) {
      throw new Error(
        result.stderr.trim() ||
          'Não foi possível concluir o login do Claude Code. Tente executar `claude auth login` no terminal.',
      )
    }
    return
  }

  const rpc = await client(provider, configured)
  let loginTimer: ReturnType<typeof setTimeout> | undefined
  try {
    if (provider === 'codex') {
      const current = await rpc.request('account/read', { refreshToken: false })
      if (current.account || current.requiresOpenaiAuth === false) return
      const done = new Promise<void>((resolve, reject) => {
        loginTimer = setTimeout(() => reject(new Error('Tempo de login esgotado.')), 180000)
        rpc.on('notification', (message: { method: string; params?: { success?: boolean } }) => {
          if (message.method !== 'account/login/completed') return
          clearTimeout(loginTimer)
          if (message.params?.success) resolve()
          else reject(new Error('O login do Codex não foi concluído.'))
        })
      })
      const login = await rpc.request('account/login/start', {
        type: 'chatgpt',
        useHostedLoginSuccessPage: true,
        appBrand: 'chatgpt',
      })
      const url = new URL(login.authUrl)
      if (url.protocol !== 'https:') throw new Error('A CLI retornou uma URL de login inválida.')
      await shell.openExternal(url.toString())
      await done
      const result = await rpc.request('account/read', { refreshToken: false })
      if (!result.account && result.requiresOpenaiAuth !== false)
        throw new Error('A conta não foi confirmada pelo Codex.')
    } else {
      const methods =
        (rpc as JsonRpc & { authMethods?: Array<{ id: string; name: string }> }).authMethods ?? []
      const method =
        methods.find((item) => item.id === 'oauth-personal') ??
        methods.find((item) => item.id === 'gemini-api-key') ??
        methods[0]
      if (!method)
        throw new Error(
          provider === 'opencode'
            ? 'Configure um provedor ou faça login via `opencode auth login` no terminal e clique em Verificar novamente.'
            : 'Esta CLI não oferece um método de autenticação compatível.',
        )
      await rpc.request('authenticate', { methodId: method.id }, 180000)
    }
  } finally {
    clearTimeout(loginTimer)
    rpc.close()
  }
}
