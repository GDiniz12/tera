import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  buildCronFromPreset,
  describeCron,
  isValidCron,
  matchesCron,
  nextCronDates,
  parseCron,
} from '../src/shared/cron'
import {
  applyBotMemoryUpdate,
  buildBotInstructions,
  extractBotMemoryUpdate,
} from '../src/shared/bot-memory'
import { schemas } from '../src/shared/validation'
import { Store } from '../src/main/store'
import { BotManager } from '../src/main/bots'
import type { BotEvent, Project, Run } from '../src/shared/types'

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'tera-bots-test-'))
}

describe('cron parser e utilitários', () => {
  it('valida expressões cron padrão e rejeita inválidas', () => {
    expect(isValidCron('*/15 * * * *')).toBe(true)
    expect(isValidCron('0 9 * * 1-5')).toBe(true)
    expect(isValidCron('30 18 * * 0,7')).toBe(true)
    expect(isValidCron('* * *')).toBe(false)
    expect(isValidCron('60 * * * *')).toBe(false)
    expect(isValidCron('0 24 * * *')).toBe(false)
    expect(isValidCron('*/0 * * * *')).toBe(false)
  })

  it('calcula próximos disparos determinísticos', () => {
    const base = new Date(2027, 0, 4, 8, 50, 0) // Segunda 08:50
    const next = nextCronDates('*/15 * * * *', 3, base)
    expect(next).toHaveLength(3)
    expect(next[0]!.getHours()).toBe(9)
    expect(next[0]!.getMinutes()).toBe(0)
    expect(next[1]!.getMinutes()).toBe(15)
    expect(next[2]!.getMinutes()).toBe(30)
  })

  it('gera cron a partir de presets e descreve em pt-BR', () => {
    expect(buildCronFromPreset({ kind: 'interval', every: 10, unit: 'minutes' })).toBe('*/10 * * * *')
    expect(buildCronFromPreset({ kind: 'interval', every: 2, unit: 'hours' })).toBe('0 */2 * * *')
    expect(buildCronFromPreset({ kind: 'daily', hour: 9, minute: 30 })).toBe('30 9 * * *')
    expect(buildCronFromPreset({ kind: 'weekly', days: [1, 3, 5], hour: 8, minute: 0 })).toBe(
      '0 8 * * 1,3,5',
    )
    expect(describeCron('*/10 * * * *')).toBe('A cada 10 minutos')
    expect(describeCron('0 9 * * 1-5')).toBe('Seg a Sex às 09:00')
  })

  it('trata domingo como 0 e 7', () => {
    const parsed = parseCron('0 10 * * 7')
    const sunday = new Date(2027, 0, 3, 10, 0, 0)
    expect(matchesCron(parsed, sunday)).toBe(true)
  })
})

describe('memória persistente do bot', () => {
  it('extrai atualização de memória em modo replace e append', () => {
    expect(extractBotMemoryUpdate('Resposta normal sem tag')).toBeNull()
    expect(
      extractBotMemoryUpdate('Resumo final.\n<tera-bot-memory>\nFato A\n</tera-bot-memory>'),
    ).toEqual({ mode: 'replace', content: 'Fato A' })
    expect(
      extractBotMemoryUpdate(
        'Resumo.\n<tera-bot-memory mode="append">Fato B</tera-bot-memory>',
      ),
    ).toEqual({ mode: 'append', content: 'Fato B' })
  })

  it('aplica atualização e compõe instruções complementares', () => {
    expect(applyBotMemoryUpdate('Item 1', { mode: 'append', content: 'Item 2' })).toBe(
      'Item 1\n\nItem 2',
    )
    expect(applyBotMemoryUpdate('Item 1', { mode: 'replace', content: 'Novo' })).toBe('Novo')

    const text = buildBotInstructions(
      {
        id: 'b1',
        projectId: 'p1',
        name: 'Revisor',
        role: 'Qualidade',
        description: 'Revisa diffs',
        instructions: 'Seja objetivo.',
        avatar: { shape: 'cercle', color: 'bleu', expression: 'attentif' },
        provider: 'codex',
        model: 'gpt-5',
        autonomy: 'approve',
        historyMode: 'isolated',
        enabled: true,
        memory: 'Evitar false positives em mocks.',
        routines: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      'Instrução global.',
    )
    expect(text).toContain('Instrução global.')
    expect(text).toContain('Revisor')
    expect(text).toContain('Evitar false positives em mocks.')
    expect(text).toContain('<tera-bot-memory>')
  })
})

describe('Store migração v1 -> v2 e BotManager', () => {
  it('migra banco v1 preservando dados e suporta exclusão em cascata', () => {
    const dir = makeTempDir()
    const dbPath = join(dir, 'terabyte.sqlite')
    try {
      const legacy = new DatabaseSync(dbPath)
      legacy.exec(`BEGIN;
        CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE runs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE events (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, data TEXT NOT NULL);
        CREATE INDEX events_run ON events(run_id);
        CREATE TABLE preferences (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        PRAGMA user_version=1; COMMIT;`)
      const project: Project = {
        id: 'proj-1',
        name: 'Projeto Teste',
        path: dir,
        createdAt: new Date().toISOString(),
      }
      legacy
        .prepare('INSERT INTO projects (id,data) VALUES (?,?)')
        .run(project.id, JSON.stringify(project))
      legacy.close()

      const store = new Store(dbPath)
      expect(store.snapshot().projects).toHaveLength(1)
      expect(store.snapshot().bots).toEqual([])

      const commonRun: Run = {
        id: 'run-common',
        projectId: project.id,
        title: 'Conversa comum',
        provider: 'codex',
        model: 'gpt-5',
        autonomy: 'approve',
        status: 'completed',
        worktree: dir,
        branch: 'main',
        baseCommit: '',
        createdAt: new Date().toISOString(),
      }
      const botRun: Run = {
        ...commonRun,
        id: 'run-bot',
        botId: 'bot-1',
        title: 'Bot — Rotina',
      }
      store.put('runs', commonRun)
      store.put('runs', botRun)
      store.event(commonRun.id, 'user', 'oi')
      store.event(botRun.id, 'user', 'rodar rotina')
      store.put('bots', {
        id: 'bot-1',
        projectId: project.id,
        name: 'Guardião',
        role: 'QA',
        description: '',
        instructions: '',
        avatar: { shape: 'cercle', color: 'vert', expression: 'neutre' },
        provider: 'codex',
        model: 'gpt-5',
        autonomy: 'approve',
        historyMode: 'isolated',
        enabled: true,
        memory: 'nota',
        routines: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      store.addBotLog({
        botId: 'bot-1',
        trigger: 'manual',
        status: 'started',
        runId: botRun.id,
      })

      const removed = store.deleteBotCascade('bot-1')
      expect(removed).toEqual(['run-bot'])
      expect(store.all('bots')).toHaveLength(0)
      expect(store.botLogs('bot-1')).toHaveLength(0)
      expect(store.all<Run>('runs').map((r) => r.id)).toEqual(['run-common'])
      expect(store.events('run-bot')).toHaveLength(0)
      expect(store.events('run-common')).toHaveLength(1)
      store.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('pula cron quando bot está ocupado, clona bot e atualiza memória ao concluir', async () => {
    const dir = makeTempDir()
    const dbPath = join(dir, 'terabyte.sqlite')
    const store = new Store(dbPath)
    try {
      const p1: Project = { id: 'p1', name: 'P1', path: dir, createdAt: new Date().toISOString() }
      const p2: Project = { id: 'p2', name: 'P2', path: dir, createdAt: new Date().toISOString() }
      store.put('projects', p1)
      store.put('projects', p2)

      let observer: ((run: Run, prev: Run['status']) => void) | undefined
      const fakeRuns = {
        setStatusObserver: vi.fn((fn: (run: Run, prev: Run['status']) => void) => {
          observer = fn
        }),
        disposeRun: vi.fn(),
        start: vi.fn(async (input: any, meta: any) => {
          const run: Run = {
            id: `run-${Math.random().toString(36).slice(2, 8)}`,
            projectId: input.projectId,
            botId: meta.botId,
            routineId: meta.routineId,
            trigger: meta.trigger,
            title: meta.title,
            provider: input.provider,
            model: input.model,
            autonomy: input.autonomy,
            status: 'running',
            worktree: dir,
            branch: 'main',
            baseCommit: '',
            createdAt: new Date().toISOString(),
          }
          store.put('runs', run)
          return run
        }),
        send: vi.fn(),
      }

      const emitted: BotEvent[] = []
      const manager = new BotManager({
        store,
        runs: fakeRuns as any,
        changed: vi.fn(),
        emitBotEvent: (ev) => emitted.push(ev),
      })

      const bot = manager.saveBot({
        projectId: p1.id,
        name: 'Revisor',
        role: 'Qualidade',
        description: 'Revisa código',
        instructions: 'Seja rigoroso',
        avatar: { shape: 'squircle', color: 'bleu', expression: 'attentif' },
        provider: 'codex',
        model: 'gpt-5',
        autonomy: 'approve',
        historyMode: 'isolated',
        enabled: true,
        routines: [
          {
            name: 'Checagem',
            prompt: 'Checar diffs',
            cron: '0 9 * * *',
            enabled: true,
          },
        ],
      })

      // Disparo via tick às 09:00
      await manager.tick(new Date(2027, 0, 4, 9, 0, 0))
      expect(fakeRuns.start).toHaveBeenCalledTimes(1)

      // Segundo disparo cron enquanto bot ainda está em 'running' deve ser ignorado (skipped)
      const skipped = await manager.triggerRoutine(bot.id, bot.routines[0]!.id, 'cron')
      expect(skipped).toBeNull()
      expect(emitted.some((e) => e.type === 'skipped')).toBe(true)

      // Concluir a execução com atualização de memória
      const activeRun = store.all<Run>('runs')[0]!
      store.event(
        activeRun.id,
        'assistant',
        'Tudo certo.\n<tera-bot-memory>Lembrar de validar migrations.</tera-bot-memory>',
      )
      const completedRun: Run = { ...activeRun, status: 'completed' }
      store.put('runs', completedRun)
      observer?.(completedRun, 'running')

      const refreshed = store.get<typeof bot>('bots', bot.id)
      expect(refreshed.memory).toBe('Lembrar de validar migrations.')
      expect(refreshed.routines[0]!.lastStatus).toBe('completed')

      // Clonagem para outro projeto
      const cloned = manager.cloneBot({ botId: bot.id, targetProjectId: p2.id })
      expect(cloned.projectId).toBe(p2.id)
      expect(cloned.memory).toBe('Lembrar de validar migrations.')
      expect(cloned.routines).toHaveLength(1)
      expect(cloned.routines[0]!.id).not.toBe(bot.routines[0]!.id)

      // Pausar todos no projeto P1
      manager.setAllBotsEnabled(p1.id, false)
      expect(store.get<typeof bot>('bots', bot.id).enabled).toBe(false)
      expect(store.get<typeof bot>('bots', cloned.id).enabled).toBe(true)
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('valida saveBot no schema Zod rejeitando cron inválido', () => {
    const result = schemas.saveBot.safeParse({
      projectId: 'p1',
      name: 'Bot',
      role: 'QA',
      description: '',
      instructions: '',
      avatar: { shape: 'cercle', color: 'creme', expression: 'neutre' },
      provider: 'codex',
      model: 'gpt-5',
      autonomy: 'approve',
      historyMode: 'isolated',
      enabled: true,
      routines: [
        {
          name: 'Ruim',
          prompt: 'Teste',
          cron: 'invalido',
          enabled: true,
        },
      ],
    })
    expect(result.success).toBe(false)
  })
})
