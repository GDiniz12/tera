import { randomUUID } from 'node:crypto'
import { applyBotMemoryUpdate, extractBotMemoryUpdate } from '../shared/bot-memory'
import { matchesCron, parseCron } from '../shared/cron'
import type {
  Bot,
  BotEvent,
  BotRoutine,
  BotRoutineLog,
  Operations,
  Project,
  Run,
} from '../shared/types'
import { Store } from './store'
import { Runs } from './runs'

const ACTIVE_RUN_STATUSES = new Set<Run['status']>(['starting', 'running', 'waiting'])
const SCHEDULER_TICK_MS = 15_000

function minuteKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const h = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d} ${h}:${min}`
}

export interface BotManagerDeps {
  store: Store
  runs: Runs
  changed: (runId?: string) => void
  emitBotEvent: (event: BotEvent) => void
  canRunInProject?: (projectId: string) => Promise<boolean> | boolean
  notifyNative?: (input: { title: string; body: string; projectId: string; runId?: string }) => void
}

export class BotManager {
  private timer: ReturnType<typeof setInterval> | undefined
  private lastMinuteFired = new Map<string, string>()
  private stopped = false

  constructor(private deps: BotManagerDeps) {
    this.deps.runs.setStatusObserver((run, previousStatus) => {
      this.handleRunStatusChange(run, previousStatus)
    })
  }

  startScheduler() {
    if (this.timer || this.stopped) return
    this.timer = setInterval(() => {
      void this.tick(new Date())
    }, SCHEDULER_TICK_MS)
  }

  stopScheduler() {
    this.stopped = true
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  saveBot(input: Operations['saveBot']['input']): Bot {
    this.deps.store.get<Project>('projects', input.projectId)
    const existing = input.id ? this.deps.store.get<Bot>('bots', input.id) : undefined
    if (existing && existing.projectId !== input.projectId) {
      throw new Error('Bot pertence a outro projeto.')
    }
    const existingRoutines = new Map((existing?.routines ?? []).map((r) => [r.id, r]))
    const routines: BotRoutine[] = input.routines.map((routine) => {
      const prev = routine.id ? existingRoutines.get(routine.id) : undefined
      return {
        id: prev?.id ?? randomUUID(),
        name: routine.name.trim(),
        prompt: routine.prompt.trim(),
        cron: routine.cron.trim(),
        enabled: routine.enabled,
        ...(routine.historyMode ? { historyMode: routine.historyMode } : {}),
        ...(prev?.lastTriggeredAt ? { lastTriggeredAt: prev.lastTriggeredAt } : {}),
        ...(prev?.lastStatus ? { lastStatus: prev.lastStatus } : {}),
        ...(prev?.lastError ? { lastError: prev.lastError } : {}),
        ...(prev?.lastRunId ? { lastRunId: prev.lastRunId } : {}),
      }
    })

    const now = new Date().toISOString()
    const bot: Bot = {
      id: existing?.id ?? randomUUID(),
      projectId: input.projectId,
      name: input.name.trim(),
      role: input.role.trim(),
      description: input.description.trim(),
      instructions: input.instructions,
      avatar: {
        shape: input.avatar.shape,
        color: input.avatar.color,
        expression: input.avatar.expression,
      },
      provider: input.provider,
      model: input.model,
      ...(input.effort ? { effort: input.effort } : {}),
      autonomy: input.autonomy,
      historyMode: input.historyMode,
      enabled: input.enabled,
      memory: input.memory ?? existing?.memory ?? '',
      routines,
      ...(existing?.primaryRunId ? { primaryRunId: existing.primaryRunId } : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    this.deps.store.put('bots', bot)
    this.deps.changed()
    return bot
  }

  deleteBot(botId: string) {
    this.deps.store.get<Bot>('bots', botId)
    const runIds = this.deps.store
      .all<Run>('runs')
      .filter((r) => r.botId === botId)
      .map((r) => r.id)
    for (const runId of runIds) {
      this.deps.runs.disposeRun(runId)
    }
    this.deps.store.deleteBotCascade(botId)
    this.deps.changed()
  }

  cloneBot(input: Operations['cloneBot']['input']): Bot {
    const source = this.deps.store.get<Bot>('bots', input.botId)
    this.deps.store.get<Project>('projects', input.targetProjectId)
    const now = new Date().toISOString()
    const cloned: Bot = {
      ...source,
      id: randomUUID(),
      projectId: input.targetProjectId,
      name: (input.name?.trim() || `${source.name} (cópia)`).slice(0, 120),
      primaryRunId: undefined,
      routines: source.routines.map((routine) => ({
        id: randomUUID(),
        name: routine.name,
        prompt: routine.prompt,
        cron: routine.cron,
        enabled: routine.enabled,
        ...(routine.historyMode ? { historyMode: routine.historyMode } : {}),
      })),
      createdAt: now,
      updatedAt: now,
    }
    this.deps.store.put('bots', cloned)
    this.deps.changed()
    return cloned
  }

  setBotEnabled(botId: string, enabled: boolean): Bot {
    const bot = this.deps.store.get<Bot>('bots', botId)
    const updated: Bot = { ...bot, enabled, updatedAt: new Date().toISOString() }
    this.deps.store.put('bots', updated)
    this.deps.changed()
    return updated
  }

  setAllBotsEnabled(projectId: string, enabled: boolean) {
    this.deps.store.get<Project>('projects', projectId)
    const now = new Date().toISOString()
    for (const bot of this.deps.store.all<Bot>('bots')) {
      if (bot.projectId !== projectId) continue
      if (bot.enabled === enabled) continue
      this.deps.store.put('bots', { ...bot, enabled, updatedAt: now })
    }
    this.deps.changed()
  }

  setRoutineEnabled(botId: string, routineId: string, enabled: boolean): Bot {
    const bot = this.deps.store.get<Bot>('bots', botId)
    let found = false
    const routines = bot.routines.map((routine) => {
      if (routine.id !== routineId) return routine
      found = true
      return { ...routine, enabled }
    })
    if (!found) throw new Error('Rotina não encontrada.')
    const updated: Bot = { ...bot, routines, updatedAt: new Date().toISOString() }
    this.deps.store.put('bots', updated)
    this.deps.changed()
    return updated
  }

  updateMemory(botId: string, memory: string): Bot {
    const bot = this.deps.store.get<Bot>('bots', botId)
    const updated: Bot = { ...bot, memory, updatedAt: new Date().toISOString() }
    this.deps.store.put('bots', updated)
    this.deps.changed()
    return updated
  }

  logs(botId: string): BotRoutineLog[] {
    this.deps.store.get<Bot>('bots', botId)
    return this.deps.store.botLogs(botId)
  }

  isBotBusy(botId: string): boolean {
    return this.deps.store
      .all<Run>('runs')
      .some((run) => run.botId === botId && ACTIVE_RUN_STATUSES.has(run.status))
  }

  async sendMessage(input: Operations['sendBotMessage']['input']): Promise<Run> {
    const bot = this.deps.store.get<Bot>('bots', input.botId)
    if (this.isBotBusy(bot.id)) {
      throw new Error('Este bot já está executando uma tarefa. Aguarde ou cancele antes de enviar.')
    }
    const existingPrimary =
      !input.newRun && bot.primaryRunId
        ? this.deps.store.tryGet<Run>('runs', bot.primaryRunId)
        : undefined
    if (existingPrimary && existingPrimary.botId === bot.id) {
      this.deps.runs.send(existingPrimary.id, input.text, input.attachments)
      return this.deps.store.get<Run>('runs', existingPrimary.id)
    }
    const run = await this.deps.runs.start(
      {
        projectId: bot.projectId,
        provider: bot.provider,
        model: bot.model,
        effort: bot.effort,
        autonomy: bot.autonomy,
        prompt: input.text,
        attachments: input.attachments,
      },
      {
        botId: bot.id,
        trigger: 'user',
        title: `${bot.name} — ${input.text.trim().slice(0, 50) || 'Conversa'}`,
      },
    )
    this.deps.store.put('bots', {
      ...bot,
      primaryRunId: run.id,
      updatedAt: new Date().toISOString(),
    })
    this.deps.changed()
    return run
  }

  async triggerRoutine(
    botId: string,
    routineId: string,
    trigger: 'cron' | 'manual' = 'manual',
  ): Promise<Run | null> {
    const bot = this.deps.store.get<Bot>('bots', botId)
    const routine = bot.routines.find((r) => r.id === routineId)
    if (!routine) throw new Error('Rotina não encontrada.')

    if (this.isBotBusy(bot.id)) {
      if (trigger === 'cron') {
        const message = 'Bot já está em execução; disparo agendado ignorado.'
        this.recordRoutineState(bot.id, routine.id, {
          lastTriggeredAt: new Date().toISOString(),
          lastStatus: 'skipped',
          lastError: message,
        })
        this.deps.store.addBotLog({
          botId: bot.id,
          routineId: routine.id,
          routineName: routine.name,
          trigger: 'cron',
          status: 'skipped',
          message,
        })
        this.deps.emitBotEvent({
          type: 'skipped',
          botId: bot.id,
          botName: bot.name,
          projectId: bot.projectId,
          routineId: routine.id,
          routineName: routine.name,
          message,
        })
        this.deps.changed()
        return null
      }
      throw new Error('Este bot já está executando uma tarefa. Aguarde ou cancele antes de disparar.')
    }

    if (this.deps.canRunInProject) {
      const allowed = await this.deps.canRunInProject(bot.projectId)
      if (!allowed) {
        const message = 'Operação Git em andamento no projeto; disparo ignorado.'
        if (trigger === 'cron') {
          this.recordRoutineState(bot.id, routine.id, {
            lastTriggeredAt: new Date().toISOString(),
            lastStatus: 'skipped',
            lastError: message,
          })
          this.deps.store.addBotLog({
            botId: bot.id,
            routineId: routine.id,
            routineName: routine.name,
            trigger: 'cron',
            status: 'skipped',
            message,
          })
          this.deps.changed()
          return null
        }
        throw new Error(message)
      }
    }

    const now = new Date().toISOString()
    const historyMode = routine.historyMode ?? bot.historyMode
    const routinePrompt = `[Rotina: ${routine.name}]\n\n${routine.prompt}`

    try {
      let run: Run
      const existingPrimary =
        historyMode === 'continuous' && bot.primaryRunId
          ? this.deps.store.tryGet<Run>('runs', bot.primaryRunId)
          : undefined

      if (existingPrimary && existingPrimary.botId === bot.id) {
        this.deps.store.put('runs', {
          ...existingPrimary,
          routineId: routine.id,
          trigger,
        })
        this.deps.runs.send(existingPrimary.id, routinePrompt)
        run = this.deps.store.get<Run>('runs', existingPrimary.id)
      } else {
        run = await this.deps.runs.start(
          {
            projectId: bot.projectId,
            provider: bot.provider,
            model: bot.model,
            effort: bot.effort,
            autonomy: bot.autonomy,
            prompt: routinePrompt,
          },
          {
            botId: bot.id,
            routineId: routine.id,
            trigger,
            title: `${bot.name} — ${routine.name}`,
          },
        )
        if (historyMode === 'continuous') {
          const freshBot = this.deps.store.get<Bot>('bots', bot.id)
          this.deps.store.put('bots', {
            ...freshBot,
            primaryRunId: run.id,
            updatedAt: now,
          })
        }
      }

      this.recordRoutineState(bot.id, routine.id, {
        lastTriggeredAt: now,
        lastStatus: 'running',
        lastError: undefined,
        lastRunId: run.id,
      })
      this.deps.store.addBotLog({
        botId: bot.id,
        routineId: routine.id,
        routineName: routine.name,
        trigger,
        status: 'started',
        runId: run.id,
      })
      this.deps.emitBotEvent({
        type: 'started',
        botId: bot.id,
        botName: bot.name,
        projectId: bot.projectId,
        routineId: routine.id,
        routineName: routine.name,
        runId: run.id,
      })
      this.deps.changed()
      return run
    } catch (error: any) {
      const message = error?.message || 'Falha ao iniciar execução da rotina.'
      this.recordRoutineState(bot.id, routine.id, {
        lastTriggeredAt: now,
        lastStatus: 'failed',
        lastError: message,
      })
      this.deps.store.addBotLog({
        botId: bot.id,
        routineId: routine.id,
        routineName: routine.name,
        trigger,
        status: 'failed',
        message,
      })
      this.deps.emitBotEvent({
        type: 'failed',
        botId: bot.id,
        botName: bot.name,
        projectId: bot.projectId,
        routineId: routine.id,
        routineName: routine.name,
        message,
      })
      this.deps.notifyNative?.({
        title: `Bot ${bot.name} falhou`,
        body: `${routine.name}: ${message}`,
        projectId: bot.projectId,
      })
      this.deps.changed()
      if (trigger === 'manual') throw error
      return null
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (this.stopped) return
    const key = minuteKey(now)
    const bots = this.deps.store.all<Bot>('bots')
    for (const bot of bots) {
      if (!bot.enabled) continue
      for (const routine of bot.routines) {
        if (!routine.enabled) continue
        const fireKey = `${bot.id}:${routine.id}`
        if (this.lastMinuteFired.get(fireKey) === key) continue
        try {
          const parsed = parseCron(routine.cron)
          if (!matchesCron(parsed, now)) continue
          this.lastMinuteFired.set(fireKey, key)
          void this.triggerRoutine(bot.id, routine.id, 'cron')
        } catch {
          // Expressão cron inválida é ignorada silenciosamente no tick
        }
      }
    }
  }

  private recordRoutineState(
    botId: string,
    routineId: string,
    patch: Partial<Pick<BotRoutine, 'lastTriggeredAt' | 'lastStatus' | 'lastError' | 'lastRunId'>>,
  ) {
    const bot = this.deps.store.tryGet<Bot>('bots', botId)
    if (!bot) return
    const routines = bot.routines.map((r) => (r.id === routineId ? { ...r, ...patch } : r))
    this.deps.store.put('bots', { ...bot, routines, updatedAt: new Date().toISOString() })
  }

  private handleRunStatusChange(run: Run, previousStatus: Run['status']) {
    if (this.stopped || !run.botId || run.status === previousStatus) return
    const bot = this.deps.store.tryGet<Bot>('bots', run.botId)
    if (!bot) return
    const routine = run.routineId ? bot.routines.find((r) => r.id === run.routineId) : undefined

    if (run.status === 'waiting') {
      this.deps.emitBotEvent({
        type: 'waiting',
        botId: bot.id,
        botName: bot.name,
        projectId: bot.projectId,
        routineId: routine?.id,
        routineName: routine?.name,
        runId: run.id,
        message: 'Aguardando aprovação ou resposta.',
      })
      return
    }

    if (run.status === 'completed' && ACTIVE_RUN_STATUSES.has(previousStatus)) {
      const events = this.deps.store.events(run.id)
      const lastAssistant = [...events].reverse().find((ev) => ev.kind === 'assistant')
      if (lastAssistant) {
        const memoryUpdate = extractBotMemoryUpdate(lastAssistant.text)
        if (memoryUpdate) {
          const freshBot = this.deps.store.tryGet<Bot>('bots', bot.id)
          if (freshBot) {
            const nextMemory = applyBotMemoryUpdate(freshBot.memory, memoryUpdate)
            this.deps.store.put('bots', {
              ...freshBot,
              memory: nextMemory,
              updatedAt: new Date().toISOString(),
            })
          }
        }
      }
      if (routine) {
        this.recordRoutineState(bot.id, routine.id, {
          lastStatus: 'completed',
          lastError: undefined,
          lastRunId: run.id,
        })
        this.deps.store.addBotLog({
          botId: bot.id,
          routineId: routine.id,
          routineName: routine.name,
          trigger: run.trigger === 'cron' ? 'cron' : 'manual',
          status: 'completed',
          runId: run.id,
        })
        this.deps.emitBotEvent({
          type: 'completed',
          botId: bot.id,
          botName: bot.name,
          projectId: bot.projectId,
          routineId: routine.id,
          routineName: routine.name,
          runId: run.id,
        })
      }
      this.deps.changed()
      return
    }

    if (run.status === 'failed' && ACTIVE_RUN_STATUSES.has(previousStatus)) {
      const message = run.error || 'A execução falhou.'
      if (routine) {
        this.recordRoutineState(bot.id, routine.id, {
          lastStatus: 'failed',
          lastError: message,
          lastRunId: run.id,
        })
        this.deps.store.addBotLog({
          botId: bot.id,
          routineId: routine.id,
          routineName: routine.name,
          trigger: run.trigger === 'cron' ? 'cron' : 'manual',
          status: 'failed',
          runId: run.id,
          message,
        })
        this.deps.emitBotEvent({
          type: 'failed',
          botId: bot.id,
          botName: bot.name,
          projectId: bot.projectId,
          routineId: routine.id,
          routineName: routine.name,
          runId: run.id,
          message,
        })
        this.deps.notifyNative?.({
          title: `Bot ${bot.name} falhou`,
          body: `${routine.name}: ${message}`,
          projectId: bot.projectId,
          runId: run.id,
        })
      }
      this.deps.changed()
      return
    }

    if (run.status === 'cancelled' && routine && routine.lastStatus === 'running') {
      this.recordRoutineState(bot.id, routine.id, {
        lastStatus: 'failed',
        lastError: 'Execução cancelada pelo usuário.',
        lastRunId: run.id,
      })
      this.deps.changed()
    }
  }
}
