import { randomUUID } from 'node:crypto'
import { DEFAULT_NOTIFICATION_SETTINGS, normalizeSettings } from '../shared/settings'
import type {
  ActiveContextInput,
  NotificationNavigationTarget,
  NotificationSettings,
  NotificationTestResult,
  Project,
  Run,
  RunNotificationEvent,
  RunNotificationKind,
  Settings,
} from '../shared/types'

export interface NativeNotificationHandle {
  onClick(handler: () => void): void
  onClose(handler: () => void): void
  show(): void
  close(): void
}

export interface NativeNotificationOptions {
  title: string
  body: string
  icon?: string
  silent: boolean
}

export interface NativeNotificationAdapter {
  isSupported(): boolean
  create(options: NativeNotificationOptions): NativeNotificationHandle
}

export interface RunNotifyPayload {
  kind: RunNotificationKind
  runId: string
  detail?: string
}

export interface NotificationServiceDeps {
  getSettings: () => Settings
  getRun: (runId: string) => Run | undefined
  getProject: (projectId: string) => Project | undefined
  isWindowFocused: () => boolean
  focusWindow: () => void
  emitInApp: (event: RunNotificationEvent) => void
  emitOpen: (target: NotificationNavigationTarget) => void
  nativeAdapter: NativeNotificationAdapter
  iconPath?: string
}

const TITLES: Record<RunNotificationKind, string> = {
  completed: 'Conversa concluída',
  approval: 'Aprovação pendente',
  question: 'Pergunta pendente',
}

function normalizeDetail(detail?: string, maxLength = 120): string | undefined {
  if (!detail) return undefined
  const compact = detail.replace(/\s+/g, ' ').trim()
  if (!compact) return undefined
  if (compact.length <= maxLength) return compact
  return `${compact.slice(0, maxLength - 1).trimEnd()}…`
}

export function formatNotificationContent(input: {
  kind: RunNotificationKind
  projectName: string
  runTitle: string
  detail?: string
}): { title: string; body: string; detail?: string } {
  const title = TITLES[input.kind]
  const baseLine = `${input.projectName} — ${input.runTitle}`
  const detail = normalizeDetail(input.detail)
  const body = detail && detail !== input.runTitle ? `${baseLine}\n${detail}` : baseLine
  return { title, body, detail }
}

export class NotificationService {
  private activeContext: ActiveContextInput = {}
  private activeNative = new Set<NativeNotificationHandle>()

  constructor(private deps: NotificationServiceDeps) {}

  setActiveContext(context: ActiveContextInput) {
    this.activeContext = {
      view: context.view,
      projectId: context.projectId,
      runId: context.runId,
    }
  }

  private notificationSettings(): NotificationSettings {
    return normalizeSettings(this.deps.getSettings()).notifications ?? DEFAULT_NOTIFICATION_SETTINGS
  }

  private isEventEnabled(kind: RunNotificationKind, settings: NotificationSettings): boolean {
    if (kind === 'completed') return settings.events.completed
    return settings.events.waiting
  }

  private isViewingRun(runId: string, windowFocused: boolean): boolean {
    return (
      windowFocused &&
      this.activeContext.view === 'workspace' &&
      this.activeContext.runId === runId
    )
  }

  notifyRun(payload: RunNotifyPayload): { nativeSent: boolean; inAppSent: boolean } {
    const settings = this.notificationSettings()
    if (!this.isEventEnabled(payload.kind, settings)) {
      return { nativeSent: false, inAppSent: false }
    }

    const run = this.deps.getRun(payload.runId)
    if (!run) return { nativeSent: false, inAppSent: false }
    const project = this.deps.getProject(run.projectId)
    const projectName = project?.name ?? 'Projeto'

    const windowFocused = this.deps.isWindowFocused()
    if (this.isViewingRun(run.id, windowFocused)) {
      return { nativeSent: false, inAppSent: false }
    }

    const formatted = formatNotificationContent({
      kind: payload.kind,
      projectName,
      runTitle: run.title,
      detail: payload.detail,
    })

    const event: RunNotificationEvent = {
      id: randomUUID(),
      kind: payload.kind,
      runId: run.id,
      projectId: run.projectId,
      projectName,
      runTitle: run.title,
      title: formatted.title,
      body: formatted.body,
      detail: formatted.detail,
      createdAt: new Date().toISOString(),
    }

    let nativeSent = false
    const shouldSendNative =
      settings.nativeNotifications &&
      this.deps.nativeAdapter.isSupported() &&
      (!settings.onlyWhenUnfocused || !windowFocused)

    if (shouldSendNative) {
      nativeSent = this.showNative(
        {
          title: event.title,
          body: event.body,
          icon: this.deps.iconPath,
          silent: !settings.soundEnabled,
        },
        () => {
          this.deps.focusWindow()
          this.deps.emitOpen({ projectId: run.projectId, runId: run.id })
        },
      )
    }

    let inAppSent = false
    if (settings.inAppToasts && windowFocused) {
      this.deps.emitInApp(event)
      inAppSent = true
    }

    return { nativeSent, inAppSent }
  }

  sendTest(): NotificationTestResult {
    if (!this.deps.nativeAdapter.isSupported()) {
      return {
        delivered: false,
        reason: 'Notificações nativas do sistema não são suportadas neste ambiente.',
      }
    }
    const settings = this.notificationSettings()
    const delivered = this.showNative(
      {
        title: 'Notificações do Tera ativas',
        body: 'Você receberá avisos quando uma conversa concluir ou precisar da sua ação.',
        icon: this.deps.iconPath,
        silent: !settings.soundEnabled,
      },
      () => {
        this.deps.focusWindow()
      },
    )
    return delivered
      ? { delivered: true }
      : { delivered: false, reason: 'Não foi possível exibir a notificação de teste.' }
  }

  private showNative(options: NativeNotificationOptions, onClick: () => void): boolean {
    try {
      const handle = this.deps.nativeAdapter.create(options)
      this.activeNative.add(handle)
      handle.onClick(() => {
        this.activeNative.delete(handle)
        onClick()
      })
      handle.onClose(() => {
        this.activeNative.delete(handle)
      })
      handle.show()
      return true
    } catch {
      return false
    }
  }

  close() {
    for (const handle of this.activeNative) {
      try {
        handle.close()
      } catch {
        // ignore close errors on shutdown
      }
    }
    this.activeNative.clear()
  }
}
