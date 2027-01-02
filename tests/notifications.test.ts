import { describe, expect, it, vi } from 'vitest'
import {
  NotificationService,
  formatNotificationContent,
  type NativeNotificationAdapter,
  type NativeNotificationHandle,
  type NativeNotificationOptions,
} from '../src/main/notifications'
import { DEFAULT_NOTIFICATION_SETTINGS, DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings'
import { schemas } from '../src/shared/validation'
import type {
  NotificationNavigationTarget,
  Project,
  Run,
  RunNotificationEvent,
  Settings,
} from '../src/shared/types'

interface FakeNativeRecord {
  options: NativeNotificationOptions
  shown: boolean
  closed: boolean
  triggerClick: () => void
  triggerClose: () => void
}

function createFakeNativeAdapter(supported = true) {
  const records: FakeNativeRecord[] = []
  const adapter: NativeNotificationAdapter = {
    isSupported: () => supported,
    create: (options) => {
      let clickHandler: (() => void) | undefined
      let closeHandler: (() => void) | undefined
      const record: FakeNativeRecord = {
        options,
        shown: false,
        closed: false,
        triggerClick: () => clickHandler?.(),
        triggerClose: () => closeHandler?.(),
      }
      records.push(record)
      const handle: NativeNotificationHandle = {
        onClick: (handler) => {
          clickHandler = handler
        },
        onClose: (handler) => {
          closeHandler = handler
        },
        show: () => {
          record.shown = true
        },
        close: () => {
          record.closed = true
        },
      }
      return handle
    },
  }
  return { adapter, records }
}

function makeFixtures() {
  const project: Project = {
    id: 'proj-1',
    name: 'Tera',
    path: 'C:\\projetos\\Tera',
    createdAt: '2027-01-01T00:00:00.000Z',
  }
  const run: Run = {
    id: 'run-1',
    projectId: project.id,
    title: 'Implementar notificações',
    provider: 'codex',
    model: 'gpt-5',
    autonomy: 'approve',
    status: 'waiting',
    worktree: project.path,
    branch: 'main',
    baseCommit: 'abc123',
    createdAt: '2027-01-01T00:00:00.000Z',
  }
  return { project, run }
}

describe('Notifications formatting and defaults', () => {
  it('enables native Windows notifications by default', () => {
    expect(DEFAULT_NOTIFICATION_SETTINGS.nativeNotifications).toBe(true)
    expect(DEFAULT_NOTIFICATION_SETTINGS.inAppToasts).toBe(true)
    expect(DEFAULT_NOTIFICATION_SETTINGS.soundEnabled).toBe(false)
    expect(DEFAULT_NOTIFICATION_SETTINGS.onlyWhenUnfocused).toBe(true)
    expect(normalizeSettings({}).notifications?.nativeNotifications).toBe(true)
  })

  it('formats title and body for completed, approval and question notifications', () => {
    const completed = formatNotificationContent({
      kind: 'completed',
      projectName: 'Tera',
      runTitle: 'Corrigir build',
    })
    expect(completed.title).toBe('Conversa concluída')
    expect(completed.body).toBe('Tera — Corrigir build')

    const approval = formatNotificationContent({
      kind: 'approval',
      projectName: 'Tera',
      runTitle: 'Rodar testes',
      detail: '  pnpm   test --run  ',
    })
    expect(approval.title).toBe('Aprovação pendente')
    expect(approval.body).toBe('Tera — Rodar testes\npnpm test --run')

    const longQuestion = formatNotificationContent({
      kind: 'question',
      projectName: 'Tera',
      runTitle: 'Definir arquitetura',
      detail: 'A'.repeat(150),
    })
    expect(longQuestion.title).toBe('Pergunta pendente')
    expect(longQuestion.detail?.length).toBeLessThanOrEqual(120)
    expect(longQuestion.detail?.endsWith('…')).toBe(true)
  })

  it('validates setActiveContext and testNotification IPC payloads', () => {
    expect(
      schemas.setActiveContext.parse({
        view: 'workspace',
        projectId: 'proj-1',
        runId: 'run-1',
      }),
    ).toEqual({
      view: 'workspace',
      projectId: 'proj-1',
      runId: 'run-1',
    })
    expect(schemas.setActiveContext.parse({})).toEqual({})
    expect(schemas.testNotification.parse(undefined)).toBeUndefined()
  })
})

describe('NotificationService delivery and focus rules', () => {
  it('suppresses both native and in-app notifications when user is viewing the run', () => {
    const { project, run } = makeFixtures()
    const { adapter, records } = createFakeNativeAdapter(true)
    const inAppEvents: RunNotificationEvent[] = []
    const opened: NotificationNavigationTarget[] = []

    const service = new NotificationService({
      getSettings: () => DEFAULT_SETTINGS,
      getRun: (id) => (id === run.id ? run : undefined),
      getProject: (id) => (id === project.id ? project : undefined),
      isWindowFocused: () => true,
      focusWindow: vi.fn(),
      emitInApp: (event) => inAppEvents.push(event),
      emitOpen: (target) => opened.push(target),
      nativeAdapter: adapter,
      iconPath: 'C:\\icon.png',
    })

    service.setActiveContext({ view: 'workspace', projectId: project.id, runId: run.id })
    const result = service.notifyRun({ kind: 'approval', runId: run.id, detail: 'pnpm test' })

    expect(result).toEqual({ nativeSent: false, inAppSent: false })
    expect(records).toHaveLength(0)
    expect(inAppEvents).toHaveLength(0)
  })

  it('sends native notification when window is unfocused and focuses + opens run on click', () => {
    const { project, run } = makeFixtures()
    const { adapter, records } = createFakeNativeAdapter(true)
    const inAppEvents: RunNotificationEvent[] = []
    const opened: NotificationNavigationTarget[] = []
    const focusWindow = vi.fn()

    const service = new NotificationService({
      getSettings: () => ({
        ...DEFAULT_SETTINGS,
        notifications: {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          soundEnabled: true,
        },
      }),
      getRun: (id) => (id === run.id ? run : undefined),
      getProject: (id) => (id === project.id ? project : undefined),
      isWindowFocused: () => false,
      focusWindow,
      emitInApp: (event) => inAppEvents.push(event),
      emitOpen: (target) => opened.push(target),
      nativeAdapter: adapter,
      iconPath: 'C:\\icon.png',
    })

    service.setActiveContext({ view: 'workspace', projectId: project.id, runId: run.id })
    const result = service.notifyRun({
      kind: 'question',
      runId: run.id,
      detail: 'Qual porta usar?',
    })

    expect(result).toEqual({ nativeSent: true, inAppSent: false })
    expect(inAppEvents).toHaveLength(0)
    expect(records).toHaveLength(1)
    expect(records[0].shown).toBe(true)
    expect(records[0].options).toEqual({
      title: 'Pergunta pendente',
      body: 'Tera — Implementar notificações\nQual porta usar?',
      icon: 'C:\\icon.png',
      silent: false,
    })

    records[0].triggerClick()
    expect(focusWindow).toHaveBeenCalledTimes(1)
    expect(opened).toEqual([{ projectId: project.id, runId: run.id }])
  })

  it('sends in-app toast when window is focused on another tab, and native only if onlyWhenUnfocused is false', () => {
    const { project, run } = makeFixtures()
    const { adapter, records } = createFakeNativeAdapter(true)
    const inAppEvents: RunNotificationEvent[] = []
    let settings: Settings = {
      ...DEFAULT_SETTINGS,
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        onlyWhenUnfocused: true,
      },
    }

    const service = new NotificationService({
      getSettings: () => settings,
      getRun: (id) => (id === run.id ? run : undefined),
      getProject: (id) => (id === project.id ? project : undefined),
      isWindowFocused: () => true,
      focusWindow: vi.fn(),
      emitInApp: (event) => inAppEvents.push(event),
      emitOpen: vi.fn(),
      nativeAdapter: adapter,
    })

    service.setActiveContext({ view: 'tasks' })

    const first = service.notifyRun({ kind: 'completed', runId: run.id })
    expect(first).toEqual({ nativeSent: false, inAppSent: true })
    expect(records).toHaveLength(0)
    expect(inAppEvents).toHaveLength(1)
    expect(inAppEvents[0].title).toBe('Conversa concluída')

    settings = {
      ...settings,
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        onlyWhenUnfocused: false,
        soundEnabled: false,
      },
    }
    const second = service.notifyRun({ kind: 'approval', runId: run.id, detail: 'git status' })
    expect(second).toEqual({ nativeSent: true, inAppSent: true })
    expect(records).toHaveLength(1)
    expect(records[0].options.silent).toBe(true)
    expect(inAppEvents).toHaveLength(2)
  })

  it('respects disabled event toggles and channel toggles', () => {
    const { project, run } = makeFixtures()
    const { adapter, records } = createFakeNativeAdapter(true)
    const inAppEvents: RunNotificationEvent[] = []
    let settings: Settings = {
      ...DEFAULT_SETTINGS,
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        events: {
          waiting: false,
          completed: true,
          failed: false,
        },
      },
    }

    const service = new NotificationService({
      getSettings: () => settings,
      getRun: (id) => (id === run.id ? run : undefined),
      getProject: (id) => (id === project.id ? project : undefined),
      isWindowFocused: () => false,
      focusWindow: vi.fn(),
      emitInApp: (event) => inAppEvents.push(event),
      emitOpen: vi.fn(),
      nativeAdapter: adapter,
    })

    expect(service.notifyRun({ kind: 'approval', runId: run.id })).toEqual({
      nativeSent: false,
      inAppSent: false,
    })
    expect(service.notifyRun({ kind: 'question', runId: run.id })).toEqual({
      nativeSent: false,
      inAppSent: false,
    })
    expect(records).toHaveLength(0)

    settings = {
      ...settings,
      notifications: {
        ...DEFAULT_NOTIFICATION_SETTINGS,
        nativeNotifications: false,
        events: {
          waiting: true,
          completed: false,
          failed: false,
        },
      },
    }
    expect(service.notifyRun({ kind: 'completed', runId: run.id })).toEqual({
      nativeSent: false,
      inAppSent: false,
    })
    expect(service.notifyRun({ kind: 'approval', runId: run.id })).toEqual({
      nativeSent: false,
      inAppSent: false,
    })
    expect(records).toHaveLength(0)
  })

  it('sends test notification when supported and reports error when unsupported', () => {
    const focusWindow = vi.fn()
    const { adapter, records } = createFakeNativeAdapter(true)
    const supportedService = new NotificationService({
      getSettings: () => DEFAULT_SETTINGS,
      getRun: () => undefined,
      getProject: () => undefined,
      isWindowFocused: () => true,
      focusWindow,
      emitInApp: vi.fn(),
      emitOpen: vi.fn(),
      nativeAdapter: adapter,
    })

    expect(supportedService.sendTest()).toEqual({ delivered: true })
    expect(records).toHaveLength(1)
    expect(records[0].options.silent).toBe(true)
    records[0].triggerClick()
    expect(focusWindow).toHaveBeenCalledTimes(1)

    const unsupported = createFakeNativeAdapter(false)
    const unsupportedService = new NotificationService({
      getSettings: () => DEFAULT_SETTINGS,
      getRun: () => undefined,
      getProject: () => undefined,
      isWindowFocused: () => true,
      focusWindow: vi.fn(),
      emitInApp: vi.fn(),
      emitOpen: vi.fn(),
      nativeAdapter: unsupported.adapter,
    })

    const result = unsupportedService.sendTest()
    expect(result.delivered).toBe(false)
    expect(result.reason).toBeTruthy()
  })
})
