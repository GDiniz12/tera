import { randomUUID } from 'node:crypto'
import type {
  Approval,
  Autonomy,
  ModelOption,
  Operations,
  Project,
  Provider,
  ProviderInfo,
  Run,
  Task,
} from '../shared/types'
import { permissionLevelMeta } from '../shared/permissions'
import { Store } from './store'
import { gitHeadInfo } from './git'
import { resolveCommand, inspectCommand } from './providers/process'
import { CodexAdapter, AntigravityAdapter, type Adapter } from './providers/adapters'
import { providerAuthStatus } from './providers/auth'
import { discoverDesktop } from './providers/desktop'

export class Runs {
  private adapters = new Map<string, Adapter>()
  private approvals = new Map<string, { data: Approval; answer: (option: string) => void }>()
  private busy = new Set<string>()
  private cancelling = new Set<string>()
  private stopped = false
  constructor(
    private store: Store,
    private dataDir: string,
    private changed: (runId?: string) => void,
  ) {}
  async providers(): Promise<ProviderInfo[]> {
    const settings = this.store.settings()
    return Promise.all(
      (['codex', 'antigravity'] as Provider[]).map(async (provider) => {
        const desktop = provider === 'codex' ? await discoverDesktop() : undefined
        try {
          const command = await resolveCommand(provider, settings[`${provider}Path`], desktop)
          const [version, help] = await Promise.all([
            inspectCommand(command, ['--version']),
            inspectCommand(command, ['--help']),
          ])
          const supported =
            provider === 'codex' ? help.includes('app-server') : /\bacp\b/.test(help)
          const auth: {
            connected: boolean
            accountLabel?: string
            models: ModelOption[]
          } = supported
            ? await providerAuthStatus(provider, settings[`${provider}Path`], this.dataDir).catch(
                () => ({
                  connected: false,
                  models: [],
                }),
              )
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
            path: settings[`${provider}Path`],
            error: `CLI indisponível. Instale/autentique ${provider} ou configure seu caminho. ${error.code === 'ENOENT' ? '' : error.message}`,
            models: [],
          }
        }
      }),
    )
  }
  async start(input: Operations['startRun']['input']) {
    const project = this.store.get<Project>('projects', input.projectId)
    const task = input.taskId ? this.store.get<Task>('tasks', input.taskId) : undefined
    if (task && task.projectId !== project.id) throw new Error('Tarefa pertence a outro projeto.')
    const command = await resolveCommand(
      input.provider,
      this.store.settings()[`${input.provider}Path`],
    )
    const help = await inspectCommand(command, ['--help'])
    if (!(input.provider === 'codex' ? help.includes('app-server') : /\bacp\b/.test(help)))
      throw new Error('CLI sem o protocolo exigido. Atualize-a antes de iniciar.')
    const id = randomUUID()
    const gitInfo = await gitHeadInfo(project.path)
    const run: Run = {
      id,
      projectId: project.id,
      taskId: task?.id,
      title: task?.title || input.prompt.slice(0, 80),
      provider: input.provider,
      model: input.model,
      effort: input.effort,
      autonomy: input.autonomy,
      status: 'starting',
      worktree: project.path,
      branch: gitInfo.branch,
      baseCommit: gitInfo.baseCommit,
      createdAt: new Date().toISOString(),
    }
    this.store.put('runs', run)
    this.changed(id)
    const prompt = task
      ? `Tarefa: ${task.title}\n${task.description}\n\n${input.prompt}`
      : input.prompt
    this.busy.add(id)
    void this.execute(run, prompt).finally(() => this.busy.delete(id))
    return run
  }
  details(id: string) {
    return {
      run: this.store.get<Run>('runs', id),
      events: this.store.events(id),
      approvals: [...this.approvals.values()].filter((a) => a.data.runId === id).map((a) => a.data),
      models: this.adapters.get(id)?.models ?? [],
    }
  }
  private status(id: string, status: Run['status'], error?: string) {
    if (this.stopped) return
    const run = this.store.get<Run>('runs', id)
    if (run.status === 'cancelled' && status !== 'starting') return
    this.store.put('runs', { ...run, status, error })
    if (error) this.store.event(id, 'error', error)
    if (['failed', 'completed', 'cancelled'].includes(status)) {
      this.busy.delete(id)
      for (const [key, value] of this.approvals)
        if (value.data.runId === id) this.approvals.delete(key)
    }
    if (status === 'failed') {
      this.adapters.get(id)?.close()
      this.adapters.delete(id)
    }
    this.changed(id)
  }
  private async execute(run: Run, text: string) {
    try {
      this.store.event(run.id, 'user', text)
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
        const command = await resolveCommand(
          run.provider,
          this.store.settings()[`${run.provider}Path`],
        )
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
          },
          allowedCommands: () => this.store.get<Run>('runs', run.id).allowedCommands ?? [],
        }
        adapter =
          run.provider === 'codex'
            ? new CodexAdapter(command, run, hooks)
            : new AntigravityAdapter(command, run, hooks)
        this.adapters.set(run.id, adapter)
        await adapter.start()
      }
      if (this.stopped) return
      if (this.store.get<Run>('runs', run.id).status === 'cancelled') {
        adapter.close()
        return
      }
      await adapter.send(text)
    } catch (error: any) {
      this.adapters.get(run.id)?.close()
      this.adapters.delete(run.id)
      this.status(run.id, 'failed', error.message)
    }
  }
  send(id: string, text: string) {
    const run = this.store.get<Run>('runs', id)
    if (
      this.busy.has(id) ||
      this.cancelling.has(id) ||
      ['running', 'starting', 'waiting'].includes(run.status)
    )
      throw new Error('Aguarde ou cancele o turno atual.')
    if (run.status === 'cancelled') this.store.put('runs', { ...run, status: 'starting' })
    else this.status(id, 'starting')
    this.busy.add(id)
    void this.execute(run, text).finally(() => this.busy.delete(id))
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
    this.status(
      id,
      [...this.approvals.values()].some((a) => a.data.runId === id) ? 'waiting' : 'running',
    )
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
    if (adapter) await adapter.setModel(model, effort)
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
      if (run.provider === 'codex') {
        // Re-open on next turn via thread/resume so Codex applies the new approvalPolicy and sandbox.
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
