import { randomUUID } from 'node:crypto'
import {
  ALL_PROVIDERS,
  type Approval,
  type AttachmentInput,
  type Autonomy,
  type Bot,
  type ModelOption,
  type Operations,
  type Project,
  type Provider,
  type ProviderInfo,
  type QuestionAnswer,
  type QuestionResponse,
  type QueuedPrompt,
  type Run,
  type RunAttachment,
  type Settings,
  type Task,
  type UserQuestion,
} from '../shared/types'
import { buildBotInstructions } from '../shared/bot-memory'
import { permissionLevelMeta } from '../shared/permissions'
import { finalizeActiveTurn, pauseActiveTurn, resumeActiveTurn } from '../shared/timing'
import { Store } from './store'
import { gitHeadInfo } from './git'
import {
  deleteAttachmentFile,
  readAttachmentDataUrl,
  resolveAttachmentPath,
  saveAttachments,
  stripAbsolutePath,
  type ResolvedAttachment,
} from './attachments'
import { resolveCommand, inspectCommand } from './providers/process'
import {
  CodexAdapter,
  AntigravityAdapter,
  OpenCodeAdapter,
  type Adapter,
} from './providers/adapters'
import { ClaudeAdapter } from './providers/claude'
import { LocalAdapter, discoverLocalProvider, ensureLocalServerRunning } from './providers/local'
import { providerAuthStatus } from './providers/auth'
import { discoverDesktop, discoverOpenCodeDesktop } from './providers/desktop'
import { formatQuestionSummaryForLog } from './providers/questions'
import type { RunNotifyPayload } from './notifications'

export function configuredProviderSetting(settings: Settings, provider: Provider): string {
  switch (provider) {
    case 'codex':
      return settings.codexPath
    case 'antigravity':
      return settings.antigravityPath
    case 'opencode':
      return settings.opencodePath
    case 'claude':
      return settings.claudePath
    case 'local':
      return settings.localBaseUrl
  }
}

function isCliProtocolSupported(provider: Exclude<Provider, 'local'>, help: string): boolean {
  if (provider === 'codex') return help.includes('app-server')
  if (provider === 'claude')
    return help.includes('--output-format') && help.includes('stream-json') && help.includes('--print')
  return /\bacp\b/.test(help)
}

export const MAX_QUEUED_PROMPTS = 50

export class Runs {
  private adapters = new Map<string, Adapter>()
  private approvals = new Map<string, { data: Approval; answer: (option: string) => void }>()
  private questions = new Map<
    string,
    { data: UserQuestion; answer: (response: QuestionResponse) => void }
  >()
  private busy = new Set<string>()
  private cancelling = new Set<string>()
  private stopped = false
  private statusObserver?: (run: Run, previousStatus: Run['status']) => void
  constructor(
    private store: Store,
    private dataDir: string,
    private changed: (runId?: string) => void,
    private getLocalApiKey?: () => Promise<string | null>,
    private canAutoDispatch?: (run: Run) => Promise<boolean> | boolean,
    private onNotify?: (payload: RunNotifyPayload) => void,
  ) {}
  setStatusObserver(observer: (run: Run, previousStatus: Run['status']) => void) {
    this.statusObserver = observer
  }
  disposeRun(id: string) {
    this.cancelling.add(id)
    this.busy.delete(id)
    this.adapters.get(id)?.close()
    this.adapters.delete(id)
    for (const [key, value] of this.approvals)
      if (value.data.runId === id) this.approvals.delete(key)
    for (const [key, value] of this.questions)
      if (value.data.runId === id) this.questions.delete(key)
    this.cancelling.delete(id)
  }
  async providers(): Promise<ProviderInfo[]> {
    const settings = this.store.settings()
    const localApiKey = this.getLocalApiKey ? await this.getLocalApiKey().catch(() => null) : null
    return Promise.all(
      ALL_PROVIDERS.map(async (provider) => {
        if (provider === 'local') {
          const discovery = await discoverLocalProvider(settings.localBaseUrl, {
            apiKey: localApiKey,
          })
          return {
            provider,
            source: settings.localBaseUrl.trim() ? 'custom' : 'local-server',
            local: discovery.local,
            available: discovery.available,
            connected: discovery.connected,
            version: discovery.version,
            path: discovery.baseUrl || settings.localBaseUrl,
            accountLabel: discovery.accountLabel,
            models: discovery.models,
            ...(discovery.error ? { error: discovery.error } : {}),
          }
        }
        const configured = configuredProviderSetting(settings, provider)
        const desktop =
          provider === 'codex'
            ? await discoverDesktop()
            : provider === 'opencode'
              ? await discoverOpenCodeDesktop()
              : undefined
        try {
          const command = await resolveCommand(provider, configured, desktop)
          const [version, help] = await Promise.all([
            inspectCommand(command, ['--version']),
            inspectCommand(command, ['--help']),
          ])
          const supported = isCliProtocolSupported(provider, help)
          const auth: {
            connected: boolean
            accountLabel?: string
            models: ModelOption[]
          } = supported
            ? await providerAuthStatus(provider, configured, this.dataDir).catch(() => ({
                connected: false,
                models: [],
              }))
            : { connected: false, models: [] }
          return {
            provider,
            source: command.source,
            desktop,
            version,
            path: command.path,
            available: supported,
            models: auth.connected ? auth.models : [],
            connected: auth.connected,
            accountLabel: auth.accountLabel,
            ...(supported
              ? {}
              : { error: 'A CLI instalada não anuncia o protocolo exigido. Atualize-a.' }),
          }
        } catch (error: any) {
          return {
            provider,
            desktop,
            available: false,
            version: '',
            path: configured,
            error: `CLI indisponível. Instale/autentique ${provider} ou configure seu caminho. ${error.code === 'ENOENT' ? '' : error.message}`,
            models: [],
          }
        }
      }),
    )
  }
  async start(
    input: Operations['startRun']['input'],
    botMeta?: {
      botId: string
      routineId?: string
      trigger: 'user' | 'cron' | 'manual'
      title?: string
    },
  ) {
    const project = this.store.get<Project>('projects', input.projectId)
    const task = input.taskId ? this.store.get<Task>('tasks', input.taskId) : undefined
    if (task && task.projectId !== project.id) throw new Error('Tarefa pertence a outro projeto.')
    const settings = this.store.settings()
    if (input.provider === 'local') {
      const localApiKey = this.getLocalApiKey ? await this.getLocalApiKey().catch(() => null) : null
      const discovery = await ensureLocalServerRunning(settings.localBaseUrl, {
        apiKey: localApiKey,
        autoStart: settings.providers?.autoStartLocalServer,
      })
      if (!discovery.available) {
        throw new Error(discovery.error || 'Servidor de modelos locais indisponível.')
      }
    } else {
      const command = await resolveCommand(
        input.provider,
        configuredProviderSetting(settings, input.provider),
      )
      const help = await inspectCommand(command, ['--help'])
      if (!isCliProtocolSupported(input.provider, help))
        throw new Error('CLI sem o protocolo exigido. Atualize-a antes de iniciar.')
    }
    const id = randomUUID()
    const gitInfo = await gitHeadInfo(project.path)
    const fallbackTitle = input.attachments?.[0]?.name
      ? `Anexo: ${input.attachments[0].name}`
      : 'Nova conversa'
    const initialAllowed = settings.agents?.globalAllowedCommands ?? []
    const now = new Date().toISOString()
    const run: Run = {
      id,
      projectId: project.id,
      taskId: task?.id,
      ...(botMeta?.botId ? { botId: botMeta.botId } : {}),
      ...(botMeta?.routineId ? { routineId: botMeta.routineId } : {}),
      ...(botMeta?.trigger ? { trigger: botMeta.trigger } : {}),
      title: (botMeta?.title || task?.title || input.prompt.trim() || fallbackTitle).slice(0, 80),
      provider: input.provider,
      model: input.model,
      effort: input.effort,
      autonomy: input.autonomy,
      ...(initialAllowed.length > 0 ? { allowedCommands: [...initialAllowed] } : {}),
      status: 'starting',
      worktree: project.path,
      branch: gitInfo.branch,
      baseCommit: gitInfo.baseCommit,
      createdAt: now,
      activeTurn: {
        startedAt: now,
        pausedMs: 0,
      },
    }
    this.store.put('runs', run)
    this.changed(id)
    const prompt = task
      ? `Tarefa: ${task.title}\n${task.description}\n\n${input.prompt}`
      : input.prompt
    this.busy.add(id)
    void this.execute(run, prompt, input.attachments).finally(() => this.busy.delete(id))
    return run
  }
  details(id: string) {
    return {
      run: this.store.get<Run>('runs', id),
      events: this.store.events(id),
      approvals: [...this.approvals.values()].filter((a) => a.data.runId === id).map((a) => a.data),
      questions: [...this.questions.values()].filter((q) => q.data.runId === id).map((q) => q.data),
      models: this.adapters.get(id)?.models ?? [],
    }
  }
  private hasPendingInteraction(id: string) {
    return (
      [...this.approvals.values()].some((a) => a.data.runId === id) ||
      [...this.questions.values()].some((q) => q.data.runId === id)
    )
  }
  private status(id: string, status: Run['status'], error?: string) {
    if (this.stopped) return
    const run = this.store.get<Run>('runs', id)
    if (run.status === 'cancelled' && status !== 'starting') return
    const now = new Date().toISOString()
    if (error) this.store.event(id, 'error', error)
    let nextRun: Run = { ...run, status, error }
    if (status === 'waiting') {
      if (nextRun.activeTurn) {
        nextRun = { ...nextRun, activeTurn: pauseActiveTurn(nextRun.activeTurn, now) }
      }
    } else if (status === 'running' || status === 'starting') {
      if (nextRun.activeTurn) {
        nextRun = { ...nextRun, activeTurn: resumeActiveTurn(nextRun.activeTurn, now) }
      }
    } else if (
      status === 'completed' ||
      status === 'failed' ||
      status === 'cancelled' ||
      status === 'interrupted'
    ) {
      if (nextRun.activeTurn) {
        const completedTurn = finalizeActiveTurn(
          nextRun.activeTurn,
          status,
          this.store.events(id),
          now,
        )
        nextRun = {
          ...nextRun,
          activeTurn: undefined,
          turns: [...(nextRun.turns ?? []), completedTurn],
        }
      }
      if (status !== 'completed' && nextRun.queuedPrompts?.length) {
        nextRun = { ...nextRun, queuePaused: true }
      }
    }
    this.store.put('runs', nextRun)
    if (['failed', 'completed', 'cancelled'].includes(status)) {
      this.busy.delete(id)
      for (const [key, value] of this.approvals)
        if (value.data.runId === id) this.approvals.delete(key)
      for (const [key, value] of this.questions)
        if (value.data.runId === id) this.questions.delete(key)
    }
    if (status === 'failed') {
      this.adapters.get(id)?.close()
      this.adapters.delete(id)
    }
    this.changed(id)
    this.statusObserver?.(nextRun, run.status)
    const willDrainQueue =
      status === 'completed' &&
      !this.stopped &&
      !this.cancelling.has(id) &&
      Boolean(nextRun.queuedPrompts?.length) &&
      !nextRun.queuePaused
    if (
      status === 'completed' &&
      ['starting', 'running', 'waiting'].includes(run.status) &&
      !willDrainQueue
    ) {
      this.onNotify?.({ kind: 'completed', runId: id })
    }
    if (willDrainQueue) {
      queueMicrotask(() => {
        void this.drainQueue(id)
      })
    }
  }
  private async execute(
    run: Run,
    text: string,
    attachmentInputs?: AttachmentInput[],
    preSavedAttachments?: RunAttachment[],
  ) {
    try {
      const savedAttachments: ResolvedAttachment[] = preSavedAttachments?.length
        ? preSavedAttachments.map((att) => ({
            ...att,
            absolutePath: resolveAttachmentPath(this.dataDir, run.id, att),
          }))
        : attachmentInputs?.length
          ? await saveAttachments(this.dataDir, run.id, attachmentInputs)
          : []
      const storedAttachments: RunAttachment[] = savedAttachments.map(stripAbsolutePath)
      const userEvent = this.store.event(run.id, 'user', text, storedAttachments)
      const latest = this.store.get<Run>('runs', run.id)
      if (latest.activeTurn && !latest.activeTurn.userEventId) {
        this.store.put('runs', {
          ...latest,
          activeTurn: {
            ...latest.activeTurn,
            userEventId: userEvent.id,
            startedAt: userEvent.createdAt,
          },
        })
      }
      this.changed(run.id)
      let adapter = this.adapters.get(run.id)
      if (!adapter) {
        const project = this.store.get<Project>('projects', run.projectId)
        if (run.worktree !== project.path) {
          run = {
            ...this.store.get<Run>('runs', run.id),
            worktree: project.path,
            remoteId: undefined,
          }
          this.store.put('runs', run)
        }
        const hooks = {
          event: (kind: import('../shared/types').RunEvent['kind'], value: string) => {
            if (this.stopped) return
            if (value.startsWith('\u0000')) {
              const split = value.indexOf('\u0000', 1)
              this.store.stream(run.id, value.slice(1, split), value.slice(split + 1))
            } else this.store.event(run.id, kind, value)
            this.changed(run.id)
          },
          status: (status: Run['status'], error?: string) => this.status(run.id, status, error),
          remote: (remoteId: string) => {
            if (!this.stopped)
              this.store.put('runs', { ...this.store.get<Run>('runs', run.id), remoteId })
          },
          approval: (data: Approval, answer: (option: string) => void) => {
            this.approvals.set(data.id, { data, answer })
            this.status(run.id, 'waiting')
            this.onNotify?.({
              kind: 'approval',
              runId: run.id,
              detail: data.command || data.title || data.detail,
            })
          },
          question: (data: UserQuestion, answer: (response: QuestionResponse) => void) => {
            this.questions.set(data.id, { data, answer })
            this.status(run.id, 'waiting')
            this.onNotify?.({
              kind: 'question',
              runId: run.id,
              detail: data.questions[0]?.question || data.title || data.description,
            })
          },
          allowedCommands: () => this.store.get<Run>('runs', run.id).allowedCommands ?? [],
          blockedCommands: () => this.store.settings().agents?.globalBlockedCommands ?? [],
          extraInstructions: () => {
            const globalInstructions = this.store.settings().agents?.globalInstructions ?? ''
            const currentRun = this.store.tryGet<Run>('runs', run.id)
            if (currentRun?.botId) {
              const bot = this.store.tryGet<Bot>('bots', currentRun.botId)
              if (bot) return buildBotInstructions(bot, globalInstructions)
            }
            return globalInstructions
          },
        }
        const settings = this.store.settings()
        if (run.provider === 'local') {
          const localApiKey = this.getLocalApiKey
            ? await this.getLocalApiKey().catch(() => null)
            : null
          const priorEvents = this.store
            .events(run.id)
            .slice(0, -1)
            .filter(
              (ev): ev is { id: string; runId: string; kind: 'user' | 'assistant'; text: string; createdAt: string } =>
                ev.kind === 'user' || ev.kind === 'assistant',
            )
            .map((ev) => ({ role: ev.kind, text: ev.text }))
          adapter = new LocalAdapter(settings.localBaseUrl, run, hooks, priorEvents, {
            apiKey: localApiKey,
            autoStart: settings.providers?.autoStartLocalServer,
            timeoutMs: settings.providers?.localTimeoutMs,
          })
        } else {
          const command = await resolveCommand(
            run.provider,
            configuredProviderSetting(settings, run.provider),
          )
          adapter =
            run.provider === 'codex'
              ? new CodexAdapter(command, run, hooks)
              : run.provider === 'claude'
                ? new ClaudeAdapter(command, run, hooks)
                : run.provider === 'opencode'
                  ? new OpenCodeAdapter(command, run, hooks)
                  : new AntigravityAdapter(command, run, hooks)
        }
        this.adapters.set(run.id, adapter)
        await adapter.start()
      }
      if (this.stopped) return
      if (this.store.get<Run>('runs', run.id).status === 'cancelled') {
        adapter.close()
        return
      }
      await adapter.send(text, savedAttachments)
    } catch (error: any) {
      this.adapters.get(run.id)?.close()
      this.adapters.delete(run.id)
      this.status(run.id, 'failed', error.message)
    }
  }
  send(id: string, text: string, attachments?: AttachmentInput[]) {
    const run = this.store.get<Run>('runs', id)
    if (
      this.busy.has(id) ||
      this.cancelling.has(id) ||
      ['running', 'starting', 'waiting'].includes(run.status)
    )
      throw new Error('Aguarde ou cancele o turno atual.')
    const now = new Date().toISOString()
    const startedRun: Run = {
      ...run,
      status: 'starting',
      error: undefined,
      activeTurn: {
        startedAt: now,
        pausedMs: 0,
      },
    }
    this.store.put('runs', startedRun)
    this.changed(id)
    this.busy.add(id)
    void this.execute(startedRun, text, attachments).finally(() => this.busy.delete(id))
  }
  async enqueue(
    id: string,
    text: string,
    attachmentInputs?: AttachmentInput[],
  ): Promise<QueuedPrompt> {
    const current = this.store.get<Run>('runs', id)
    if ((current.queuedPrompts?.length ?? 0) >= MAX_QUEUED_PROMPTS) {
      throw new Error(`A fila atingiu o limite de ${MAX_QUEUED_PROMPTS} prompts.`)
    }
    const savedAttachments: ResolvedAttachment[] = attachmentInputs?.length
      ? await saveAttachments(this.dataDir, id, attachmentInputs)
      : []
    const storedAttachments = savedAttachments.map(stripAbsolutePath)
    const latest = this.store.get<Run>('runs', id)
    if ((latest.queuedPrompts?.length ?? 0) >= MAX_QUEUED_PROMPTS) {
      await Promise.all(
        storedAttachments.map((att) => deleteAttachmentFile(this.dataDir, id, att)),
      )
      throw new Error(`A fila atingiu o limite de ${MAX_QUEUED_PROMPTS} prompts.`)
    }
    const item: QueuedPrompt = {
      id: randomUUID(),
      text,
      ...(storedAttachments.length ? { attachments: storedAttachments } : {}),
      createdAt: new Date().toISOString(),
    }
    const nextRun: Run = {
      ...latest,
      queuedPrompts: [...(latest.queuedPrompts ?? []), item],
    }
    this.store.put('runs', nextRun)
    this.changed(id)
    const isIdle =
      !this.busy.has(id) &&
      !this.cancelling.has(id) &&
      !['starting', 'running', 'waiting'].includes(nextRun.status)
    if (isIdle && !nextRun.queuePaused) {
      queueMicrotask(() => {
        void this.drainQueue(id)
      })
    }
    return item
  }
  async updateQueuedPrompt(
    id: string,
    promptId: string,
    text: string,
    removeAttachmentIds?: string[],
  ) {
    const run = this.store.get<Run>('runs', id)
    const queue = run.queuedPrompts ?? []
    const index = queue.findIndex((item) => item.id === promptId)
    if (index === -1) throw new Error('Prompt não encontrado na fila.')
    const target = queue[index]
    const removeSet = new Set(removeAttachmentIds ?? [])
    const existingAttachments = target.attachments ?? []
    const removedAttachments = existingAttachments.filter((att) => removeSet.has(att.id))
    const remainingAttachments = existingAttachments.filter((att) => !removeSet.has(att.id))
    const trimmed = text.trim()
    if (!trimmed && remainingAttachments.length === 0) {
      throw new Error('Informe uma mensagem ou mantenha pelo menos um anexo.')
    }
    const updatedItem: QueuedPrompt = {
      ...target,
      text: trimmed,
      ...(remainingAttachments.length ? { attachments: remainingAttachments } : {}),
    }
    if (!remainingAttachments.length) {
      delete updatedItem.attachments
    }
    const nextQueue = [...queue]
    nextQueue[index] = updatedItem
    this.store.put('runs', { ...run, queuedPrompts: nextQueue })
    this.changed(id)
    if (removedAttachments.length) {
      await Promise.all(
        removedAttachments.map((att) => deleteAttachmentFile(this.dataDir, id, att)),
      )
    }
  }
  async removeQueuedPrompt(id: string, promptId: string) {
    const run = this.store.get<Run>('runs', id)
    const queue = run.queuedPrompts ?? []
    const target = queue.find((item) => item.id === promptId)
    if (!target) return
    const nextQueue = queue.filter((item) => item.id !== promptId)
    this.store.put('runs', {
      ...run,
      queuedPrompts: nextQueue.length ? nextQueue : undefined,
      queuePaused: nextQueue.length ? run.queuePaused : undefined,
    })
    this.changed(id)
    if (target.attachments?.length) {
      await Promise.all(
        target.attachments.map((att) => deleteAttachmentFile(this.dataDir, id, att)),
      )
    }
  }
  reorderQueuedPrompt(id: string, promptId: string, direction: 'up' | 'down') {
    const run = this.store.get<Run>('runs', id)
    const queue = run.queuedPrompts ?? []
    const index = queue.findIndex((item) => item.id === promptId)
    if (index === -1) return
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= queue.length) return
    const nextQueue = [...queue]
    const [moved] = nextQueue.splice(index, 1)
    nextQueue.splice(targetIndex, 0, moved)
    this.store.put('runs', { ...run, queuedPrompts: nextQueue })
    this.changed(id)
  }
  async clearQueue(id: string) {
    const run = this.store.get<Run>('runs', id)
    const queue = run.queuedPrompts ?? []
    if (!queue.length && !run.queuePaused) return
    this.store.put('runs', {
      ...run,
      queuedPrompts: undefined,
      queuePaused: undefined,
    })
    this.changed(id)
    const attachments = queue.flatMap((item) => item.attachments ?? [])
    if (attachments.length) {
      await Promise.all(attachments.map((att) => deleteAttachmentFile(this.dataDir, id, att)))
    }
  }
  setQueuePaused(id: string, paused: boolean) {
    const run = this.store.get<Run>('runs', id)
    const queue = run.queuedPrompts ?? []
    if (!queue.length) {
      if (run.queuePaused) {
        this.store.put('runs', { ...run, queuePaused: undefined })
        this.changed(id)
      }
      return
    }
    this.store.put('runs', {
      ...run,
      queuePaused: paused ? true : undefined,
    })
    this.changed(id)
    if (!paused) {
      queueMicrotask(() => {
        void this.drainQueue(id)
      })
    }
  }
  private async drainQueue(id: string) {
    if (this.stopped || this.busy.has(id) || this.cancelling.has(id)) return
    let run: Run
    try {
      run = this.store.get<Run>('runs', id)
    } catch {
      return
    }
    if (['starting', 'running', 'waiting'].includes(run.status)) return
    if (run.queuePaused || !run.queuedPrompts?.length) return
    if (this.canAutoDispatch) {
      const allowed = await Promise.resolve(this.canAutoDispatch(run)).catch(() => false)
      if (!allowed) {
        this.store.put('runs', { ...run, queuePaused: true })
        this.store.event(
          id,
          'system',
          'Fila pausada porque uma operação Git está em andamento neste projeto.',
        )
        this.changed(id)
        return
      }
    }
    if (this.stopped || this.busy.has(id) || this.cancelling.has(id)) return
    const latest = this.store.get<Run>('runs', id)
    if (
      ['starting', 'running', 'waiting'].includes(latest.status) ||
      latest.queuePaused ||
      !latest.queuedPrompts?.length
    ) {
      return
    }
    const [next, ...rest] = latest.queuedPrompts
    const now = new Date().toISOString()
    const startedRun: Run = {
      ...latest,
      status: 'starting',
      error: undefined,
      activeTurn: {
        startedAt: now,
        pausedMs: 0,
      },
      queuedPrompts: rest.length ? rest : undefined,
      queuePaused: rest.length ? undefined : undefined,
    }
    this.store.put('runs', startedRun)
    this.changed(id)
    this.busy.add(id)
    void this.execute(startedRun, next.text, undefined, next.attachments).finally(() =>
      this.busy.delete(id),
    )
  }
  private findAttachment(runId: string, attachmentId: string): RunAttachment {
    const run = this.store.get<Run>('runs', runId)
    for (const event of this.store.events(runId)) {
      const found = event.attachments?.find((item) => item.id === attachmentId)
      if (found) return found
    }
    for (const queued of run.queuedPrompts ?? []) {
      const found = queued.attachments?.find((item) => item.id === attachmentId)
      if (found) return found
    }
    throw new Error('Anexo não encontrado.')
  }
  async readAttachment(runId: string, attachmentId: string) {
    const attachment = this.findAttachment(runId, attachmentId)
    const dataUrl = await readAttachmentDataUrl(this.dataDir, runId, attachment)
    return {
      dataUrl,
      mediaType: attachment.mediaType,
      name: attachment.name,
      size: attachment.size,
    }
  }
  attachmentPath(runId: string, attachmentId: string): string {
    const attachment = this.findAttachment(runId, attachmentId)
    return resolveAttachmentPath(this.dataDir, runId, attachment)
  }
  approve(id: string, approvalId: string, optionId: string) {
    const approval = this.approvals.get(approvalId)
    const selected = approval?.data.options.find((o) => o.id === optionId)
    if (!approval || approval.data.runId !== id || !selected)
      throw new Error('Permissão expirada ou opção inválida.')
    if (selected.rememberCommand) {
      const run = this.store.get<Run>('runs', id)
      const current = run.allowedCommands ?? []
      if (!current.includes(selected.rememberCommand)) {
        this.store.put('runs', {
          ...run,
          allowedCommands: [...current, selected.rememberCommand],
        })
      }
    }
    approval.answer(optionId)
    this.approvals.delete(approvalId)
    this.store.event(id, 'system', `Permissão respondida: ${selected.label}`)
    this.status(id, this.hasPendingInteraction(id) ? 'waiting' : 'running')
  }
  answerQuestion(
    id: string,
    questionId: string,
    action: 'submit' | 'cancel',
    answers?: Record<string, QuestionAnswer>,
  ) {
    const entry = this.questions.get(questionId)
    if (!entry || entry.data.runId !== id) {
      throw new Error('Pergunta expirada ou inválida.')
    }
    if (action === 'cancel') {
      entry.answer({ action: 'cancel' })
      this.questions.delete(questionId)
      this.store.event(id, 'system', 'Pergunta cancelada pelo usuário.')
      this.status(id, this.hasPendingInteraction(id) ? 'waiting' : 'running')
      return
    }
    const provided = answers ?? {}
    const normalized: Record<string, QuestionAnswer> = {}
    for (const item of entry.data.questions) {
      const ans = provided[item.id]
      const validOptionIds = new Set(item.options.map((o) => o.id))
      const selectedOptionIds = (ans?.selectedOptionIds ?? []).filter((optId) =>
        validOptionIds.has(optId),
      )
      if (!item.multiSelect && selectedOptionIds.length > 1) {
        throw new Error(`Selecione apenas uma opção para: ${item.question}`)
      }
      const otherText = item.allowOther !== false ? ans?.otherText?.trim() || undefined : undefined
      if (item.required !== false && selectedOptionIds.length === 0 && !otherText) {
        throw new Error(`Responda à pergunta: ${item.question}`)
      }
      normalized[item.id] = {
        selectedOptionIds,
        ...(otherText ? { otherText } : {}),
      }
    }
    entry.answer({ action: 'submit', answers: normalized })
    this.questions.delete(questionId)
    this.store.event(id, 'system', formatQuestionSummaryForLog(entry.data.questions, normalized))
    this.status(id, this.hasPendingInteraction(id) ? 'waiting' : 'running')
  }
  async cancel(id: string) {
    this.store.get<Run>('runs', id)
    this.cancelling.add(id)
    this.status(id, 'cancelled')
    try {
      await this.adapters.get(id)?.cancel()
    } finally {
      this.adapters.delete(id)
      this.busy.delete(id)
      this.cancelling.delete(id)
    }
  }
  async setModel(id: string, model: string, effort?: string) {
    const run = this.store.get<Run>('runs', id)
    if (['running', 'waiting', 'starting'].includes(run.status))
      throw new Error('Aguarde o turno terminar para alterar o modelo.')
    const adapter = this.adapters.get(id)
    if (adapter) {
      if (run.provider === 'claude') {
        adapter.close()
        this.adapters.delete(id)
      } else {
        await adapter.setModel(model, effort)
      }
    }
    this.store.put('runs', { ...run, model, effort })
    this.changed(id)
  }
  async setAutonomy(id: string, autonomy: Autonomy) {
    const run = this.store.get<Run>('runs', id)
    if (['running', 'waiting', 'starting'].includes(run.status))
      throw new Error('Aguarde o turno terminar para alterar o nível de permissão.')
    if (run.autonomy === autonomy) return
    const adapter = this.adapters.get(id)
    if (adapter) {
      if (run.provider === 'codex' || run.provider === 'claude') {
        // Re-open on next turn via resume so the CLI applies the new permission mode.
        adapter.close()
        this.adapters.delete(id)
      } else {
        await adapter.setAutonomy(autonomy)
      }
    }
    this.store.put('runs', { ...run, autonomy })
    this.store.event(
      id,
      'system',
      `Nível de permissão alterado para: ${permissionLevelMeta(autonomy).label}`,
    )
    this.changed(id)
  }
  removeAllowedCommand(id: string, pattern: string) {
    const run = this.store.get<Run>('runs', id)
    const current = run.allowedCommands ?? []
    const next = current.filter((item) => item !== pattern)
    if (next.length === current.length) return
    this.store.put('runs', { ...run, allowedCommands: next })
    this.changed(id)
  }
  close() {
    this.stopped = true
    for (const adapter of this.adapters.values()) adapter.close()
    this.adapters.clear()
  }
}
