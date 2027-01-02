import { app, BrowserWindow, dialog, ipcMain, Notification, safeStorage, shell } from 'electron'
import { join, basename, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { installProvider } from './providers/install'
import { connectProvider } from './providers/auth'
import { readProviderQuota } from './providers/quota'
import { SystemMetricsCollector } from './system-metrics'
import { watch, type FSWatcher } from 'chokidar'
import { Store } from './store'
import { SecretStore } from './secrets'
import { Runs, configuredProviderSetting } from './runs'
import { BotManager } from './bots'
import { Terminals } from './terminal'
import { SpeechService } from './speech'
import { NotificationService } from './notifications'
import { listFiles, readFile, resolveCanonicalPath, saveFile, safePath, searchFiles } from './files'
import { getDirectoryRoots, listDirectories } from './directory-browser'
import { parseWslPath } from '../shared/wsl'
import { gitStatus, projectDiff } from './git'
import {
  repositoryState,
  githubState,
  mutateRepository,
  createPull,
  withRepositoryLock,
  repositoryLocks,
} from './github'
import { schemas } from '../shared/validation'
import type {
  BotEvent,
  Context,
  NotificationNavigationTarget,
  Operation,
  Project,
  Run,
  RunNotificationEvent,
  SpeechEvent,
  Task,
  TerminalEvent,
} from '../shared/types'

const here = dirname(fileURLToPath(import.meta.url))
const windows = new Set<BrowserWindow>()
let store: Store
let secrets: SecretStore
let runs: Runs
let bots: BotManager
let terminals: Terminals
let speech: SpeechService
let notifications: NotificationService
const systemMetrics = new SystemMetricsCollector()
const watchers = new Map<
  string,
  { root: string; watcher: FSWatcher; timer?: ReturnType<typeof setTimeout> }
>()
const closeAllowed = new Set<number>()
let dataTimer: ReturnType<typeof setTimeout> | undefined
let pendingData = false
const pendingRunIds = new Set<string>()
const emit = (event: { type: 'data' | 'run' | 'files'; runId?: string }) => {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('tera:change', event)
  }
}
const emitTerminal = (event: TerminalEvent) => {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('tera:terminal', event)
  }
}
const emitSpeech = (event: SpeechEvent) => {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('tera:speech', event)
  }
}
const emitBotEvent = (event: BotEvent) => {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('tera:bot-event', event)
  }
}
const emitNotification = (event: RunNotificationEvent) => {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('tera:notification', event)
  }
}
const emitNotificationOpen = (target: NotificationNavigationTarget) => {
  for (const window of windows) {
    if (!window.isDestroyed()) window.webContents.send('tera:notification-open', target)
  }
}
function changed(runId?: string) {
  if (runId) pendingRunIds.add(runId)
  else pendingData = true
  if (dataTimer) return
  dataTimer = setTimeout(() => {
    dataTimer = undefined
    const emitData = pendingData
    const runIds = [...pendingRunIds]
    pendingData = false
    pendingRunIds.clear()
    if (emitData) emit({ type: 'data' })
    for (const id of runIds) emit({ type: 'run', runId: id })
  }, 80)
}
function rootFor(context: Context) {
  const project = store.get<Project>('projects', context.projectId)
  if (!context.runId) return project.path
  const run = store.get<Run>('runs', context.runId)
  if (run.projectId !== project.id) throw new Error('Execução pertence a outro projeto.')
  return project.path
}
async function watchRoot(root: string) {
  if (watchers.has(root)) return
  const entry: { root: string; watcher: FSWatcher; timer?: ReturnType<typeof setTimeout> } = {
    root,
    watcher: watch(root, {
      ignoreInitial: true,
      ignored: (path) =>
        relative(root, path)
          .split(/[\\/]/)
          .some((part) => ['node_modules', '.git', '.local'].includes(part)),
      depth: 15,
    }),
  }
  watchers.set(root, entry)
  entry.watcher.on('all', () => {
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => emit({ type: 'files' }), 250)
  })
  entry.watcher.on('error', () => emit({ type: 'files' }))
}
async function handle(operation: Operation, input: any, window: BrowserWindow): Promise<unknown> {
  switch (operation) {
    case 'terminalProfiles':
      return terminals.profiles(store.settings().terminal?.defaultProfileId)
    case 'terminalList': {
      store.get<Project>('projects', input.projectId)
      return terminals.list(input.projectId)
    }
    case 'terminalCreate': {
      const project = store.get<Project>('projects', input.projectId)
      return terminals.create({
        projectId: project.id,
        cwd: project.path,
        profileId: input.profileId,
        defaultProfileId: store.settings().terminal?.defaultProfileId,
        cols: input.cols,
        rows: input.rows,
      })
    }
    case 'terminalBuffer':
      return terminals.buffer(input.terminalId)
    case 'terminalWrite':
      return terminals.write(input.terminalId, input.data)
    case 'terminalResize':
      return terminals.resize(input.terminalId, input.cols, input.rows)
    case 'terminalClear':
      return terminals.clearBuffer(input.terminalId)
    case 'terminalKill':
      return terminals.kill(input.terminalId)
    case 'snapshot':
      return store.snapshot()
    case 'directoryRoots':
      return getDirectoryRoots()
    case 'listDirectories':
      return listDirectories(input.path, input.showHidden)
    case 'openProject': {
      let selectedPath = input?.path
      if (!selectedPath) {
        const result = await dialog.showOpenDialog(window, {
          properties: ['openDirectory'],
          title: 'Abrir projeto no Tera',
        })
        if (result.canceled || !result.filePaths[0]) return null
        selectedPath = result.filePaths[0]
      }
      const stat = await fs.stat(selectedPath).catch(() => null)
      if (!stat?.isDirectory()) {
        throw new Error('Selecione uma pasta válida para abrir o projeto.')
      }
      const path = await resolveCanonicalPath(selectedPath)
      const wslInfo = parseWslPath(path)
      const name =
        wslInfo && wslInfo.linuxPath === '/' ? wslInfo.distro : basename(path) || path
      const existing = store.all<Project>('projects').find((p) => p.path === path)
      const project =
        existing ||
        store.put('projects', {
          id: randomUUID(),
          name,
          path,
          createdAt: new Date().toISOString(),
        })
      changed()
      return project
    }
    case 'saveTask': {
      store.get<Project>('projects', input.projectId)
      const previous = input.id ? store.get<Task>('tasks', input.id) : undefined
      if (previous && previous.projectId !== input.projectId) throw new Error('Projeto inválido.')
      const task = store.put('tasks', {
        ...input,
        id: previous?.id ?? randomUUID(),
        createdAt: previous?.createdAt ?? new Date().toISOString(),
      })
      changed()
      return task
    }
    case 'deleteTask': {
      if (
        store
          .all<Run>('runs')
          .some(
            (r) => r.taskId === input.id && ['starting', 'running', 'waiting'].includes(r.status),
          )
      )
        throw new Error('Cancele as execuções desta tarefa antes de excluí-la.')
      store.deleteTask(input.id)
      changed()
      return
    }
    case 'settings':
      store.saveSettings(input)
      speech.setModelProfile(store.settings().speechModel ?? 'turbo')
      changed()
      return
    case 'pickExecutable': {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        title: input?.title ?? 'Selecionar executável',
        ...(process.platform === 'win32'
          ? {
              filters: [
                { name: 'Executáveis e scripts', extensions: ['exe', 'cmd', 'bat', 'ps1', 'mjs', 'js'] },
                { name: 'Todos os arquivos', extensions: ['*'] },
              ],
            }
          : {}),
      })
      if (result.canceled || !result.filePaths[0]) return null
      return result.filePaths[0]
    }
    case 'localApiKeyStatus':
      return secrets.status()
    case 'setLocalApiKey':
      return secrets.setLocalApiKey(input.apiKey)
    case 'providers':
      return runs.providers()
    case 'providerQuota':
      return readProviderQuota(
        input.provider,
        configuredProviderSetting(store.settings(), input.provider),
      )
    case 'systemMetrics':
      return systemMetrics.read()
    case 'installProvider':
      await installProvider(input.provider)
      return runs.providers()
    case 'connectProvider':
      await connectProvider(
        input.provider,
        configuredProviderSetting(store.settings(), input.provider),
      )
      changed()
      return
    case 'gitStatus':
      return gitStatus(store.get<Project>('projects', input.projectId).path)
    case 'repositoryState':
      return repositoryState(rootFor(input))
    case 'githubState':
      return githubState(rootFor(input))
    case 'githubOpen': {
      const state = await repositoryState(rootFor(input))
      if (!state.repository) throw new Error('Origin do GitHub não configurado.')
      await shell.openExternal(
        `https://github.com/${state.repository}${input.number ? `/pull/${input.number}` : ''}`,
      )
      return
    }
    case 'repositoryMutate':
    case 'githubCreatePull': {
      const root = rootFor(input)
      return withRepositoryLock(root, async () => {
        if (
          store
            .all<Run>('runs')
            .some(
              (run) =>
                run.projectId === input.projectId &&
                ['starting', 'running', 'waiting'].includes(run.status),
            )
        )
          throw new Error('Encerre as execuções de IA deste projeto antes de alterar o Git.')
        const state = await repositoryState(root)
        if (state.revision !== input.revision)
          throw new Error('O repositório mudou. Atualize e revise os dados.')
        const isPull = operation === 'githubCreatePull'
        const kind = isPull ? 'pullRequest' : input.action.kind
        if (!['stage', 'unstage', 'fetch'].includes(kind)) {
          const details: Record<string, string> = {
            commit: `Criar commit local com os arquivos preparados:\n${state.files
              .filter((f) => ![' ', '?'].includes(f.index))
              .map((f) => f.path)
              .join('\n')}\n\n${input.action?.message ?? ''}`,
            push: `Enviar a branch ${state.branch} para ${state.repository}.`,
            pull: `Atualizar ${state.branch} a partir de ${state.repository}, somente se for possível avançar sem merge.`,
            createBranch: `Criar e selecionar ${input.action?.branch ?? ''}.`,
            switchBranch: `Trocar para ${input.action?.branch ?? ''}.`,
            deleteBranch: `Excluir a branch local ${input.action?.branch ?? ''}. O Git recusará branches não integradas.`,
            pullRequest: `Criar PR em rascunho em ${state.repository}: ${state.branch} → ${input.base}\n\n${input.title}\n\n${input.body}`,
          }
          const confirmation = await dialog.showMessageBox(window, {
            type: 'question',
            buttons: ['Cancelar', 'Confirmar'],
            defaultId: 0,
            cancelId: 0,
            message: 'Confirmar operação no projeto?',
            detail: details[kind],
          })
          if (confirmation.response !== 1) return isPull ? null : false
        }
        const result = isPull
          ? await createPull(root, input)
          : await mutateRepository(root, input.revision, input.action)
        emit({ type: 'files' })
        return isPull ? result : true
      })
    }
    case 'listFiles': {
      const root = rootFor(input)
      await watchRoot(root)
      return listFiles(root, input.path, store.settings().editor?.ignoredPatterns)
    }
    case 'searchFiles':
      return searchFiles(rootFor(input), input.query, store.settings().editor?.ignoredPatterns)
    case 'readFile': {
      const root = rootFor(input)
      await watchRoot(root)
      return readFile(root, input.path)
    }
    case 'saveFile': {
      const result = await saveFile(rootFor(input), input.path, input.text, input.revision)
      emit({ type: 'files' })
      return result
    }
    case 'createFile': {
      const target = await safePath(rootFor(input), input.path, true)
      if (input.directory) await fs.mkdir(target)
      else await fs.writeFile(target, '', { flag: 'wx' })
      emit({ type: 'files' })
      return
    }
    case 'renameFile': {
      const root = rootFor(input),
        source = await safePath(root, input.path),
        target = await safePath(root, input.target, true)
      if (source === (await fs.realpath(root))) throw new Error('Não é possível renomear a raiz.')
      try {
        await fs.access(target)
        throw new Error('O destino já existe.')
      } catch (error: any) {
        if (error.code !== 'ENOENT') throw error
      }
      await fs.rename(source, target)
      emit({ type: 'files' })
      return
    }
    case 'trashFile': {
      const root = rootFor(input),
        target = await safePath(root, input.path)
      if (target === (await fs.realpath(root))) throw new Error('Não é possível excluir a raiz.')
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        buttons: ['Cancelar', 'Mover para lixeira'],
        defaultId: 0,
        cancelId: 0,
        message: `Mover ${basename(target)} para a lixeira?`,
        detail: target,
      })
      if (result.response !== 1) return false
      await shell.trashItem(target)
      emit({ type: 'files' })
      return true
    }
    case 'startRun':
      return withRepositoryLock(rootFor(input), () => runs.start(input))
    case 'runDetails':
      return runs.details(input.runId)
    case 'sendMessage': {
      const run = store.get<Run>('runs', input.runId)
      if (repositoryLocks.has(await fs.realpath(rootFor({ projectId: run.projectId }))))
        throw new Error('Aguarde a operação Git antes de continuar a IA.')
      return runs.send(input.runId, input.text, input.attachments)
    }
    case 'enqueuePrompt': {
      return runs.enqueue(input.runId, input.text, input.attachments)
    }
    case 'updateQueuedPrompt':
      return runs.updateQueuedPrompt(
        input.runId,
        input.promptId,
        input.text,
        input.removeAttachmentIds,
      )
    case 'removeQueuedPrompt':
      return runs.removeQueuedPrompt(input.runId, input.promptId)
    case 'reorderQueuedPrompt':
      return runs.reorderQueuedPrompt(input.runId, input.promptId, input.direction)
    case 'clearQueue':
      return runs.clearQueue(input.runId)
    case 'setQueuePaused': {
      if (!input.paused) {
        const run = store.get<Run>('runs', input.runId)
        if (repositoryLocks.has(await fs.realpath(rootFor({ projectId: run.projectId }))))
          throw new Error('Aguarde a operação Git antes de retomar a fila.')
      }
      return runs.setQueuePaused(input.runId, input.paused)
    }
    case 'readAttachment':
      return runs.readAttachment(input.runId, input.attachmentId)
    case 'openAttachment': {
      const filePath = runs.attachmentPath(input.runId, input.attachmentId)
      const error = await shell.openPath(filePath)
      if (error) throw new Error(error)
      return
    }
    case 'cancelRun':
      return runs.cancel(input.runId)
    case 'setModel':
      return runs.setModel(input.runId, input.model, input.effort)
    case 'setAutonomy':
      return runs.setAutonomy(input.runId, input.autonomy)
    case 'removeAllowedCommand':
      return runs.removeAllowedCommand(input.runId, input.pattern)
    case 'approve':
      return runs.approve(input.runId, input.approvalId, input.optionId)
    case 'answerQuestion':
      return runs.answerQuestion(input.runId, input.questionId, input.action, input.answers)
    case 'diff': {
      const run = store.get<Run>('runs', input.runId)
      const project = store.get<Project>('projects', run.projectId)
      return projectDiff(project.path, run.baseCommit)
    }
    case 'revealRun': {
      const run = store.get<Run>('runs', input.runId)
      const project = store.get<Project>('projects', run.projectId)
      shell.showItemInFolder(project.path)
      return
    }
    case 'transcribeAudio':
      return speech.transcribe(input)
    case 'setActiveContext':
      notifications.setActiveContext(input)
      return
    case 'testNotification':
      return notifications.sendTest()
    case 'saveBot':
      return bots.saveBot(input)
    case 'deleteBot':
      return bots.deleteBot(input.botId)
    case 'cloneBot':
      return bots.cloneBot(input)
    case 'setBotEnabled':
      return bots.setBotEnabled(input.botId, input.enabled)
    case 'setAllBotsEnabled':
      return bots.setAllBotsEnabled(input.projectId, input.enabled)
    case 'setBotRoutineEnabled':
      return bots.setRoutineEnabled(input.botId, input.routineId, input.enabled)
    case 'updateBotMemory':
      return bots.updateMemory(input.botId, input.memory)
    case 'triggerBotRoutine':
      return bots.triggerRoutine(input.botId, input.routineId, 'manual')
    case 'sendBotMessage':
      return bots.sendMessage(input)
    case 'botLogs':
      return bots.logs(input.botId)
  }
}

async function createWindow() {
  const window = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: '#0a0a0a',
    title: 'Tera',
    icon: app.isPackaged
      ? join(process.resourcesPath, 'brand/tera-icon-e.png')
      : join(here, '../../resources/brand/tera-icon-e.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (
      permission === 'media' &&
      wc === window.webContents &&
      'mediaTypes' in details &&
      Array.isArray(details.mediaTypes) &&
      details.mediaTypes.length === 1 &&
      details.mediaTypes[0] === 'audio'
    ) {
      callback(true)
      return
    }
    callback(false)
  })
  window.webContents.session.setPermissionCheckHandler((wc, permission, _origin, details) => {
    if (permission === 'media' && wc === window.webContents && details.mediaType === 'audio') {
      return true
    }
    return false
  })

  windows.add(window)
  window.on('close', (event) => {
    if (!closeAllowed.has(window.id)) {
      event.preventDefault()
      window.webContents.send('tera:close-requested')
    }
  })
  window.on('closed', () => {
    windows.delete(window)
    closeAllowed.delete(window.id)
  })
  try {
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
      await window.loadURL(process.env.ELECTRON_RENDERER_URL)
    } else await window.loadFile(join(here, '../renderer/index.html'))
  } catch (error) {
    window.destroy()
    throw error
  }
}

app.setName('Tera')
if (process.platform === 'win32') {
  app.setAppUserModelId('dev.tera.desktop')
}
app.setPath('userData', process.env.TERABYTE_DATA_DIR ?? join(app.getPath('appData'), 'terabyte'))
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(app.getPath('userData'), { recursive: true })
    store = new Store(join(app.getPath('userData'), 'terabyte.sqlite'))
    secrets = new SecretStore(app.getPath('userData'), safeStorage)
    const iconPath = app.isPackaged
      ? join(process.resourcesPath, 'brand/tera-icon-e.png')
      : join(here, '../../resources/brand/tera-icon-e.png')
    notifications = new NotificationService({
      getSettings: () => store.settings(),
      getRun: (runId) => {
        try {
          return store.get<Run>('runs', runId)
        } catch {
          return undefined
        }
      },
      getProject: (projectId) => {
        try {
          return store.get<Project>('projects', projectId)
        } catch {
          return undefined
        }
      },
      isWindowFocused: () =>
        [...windows].some((win) => !win.isDestroyed() && win.isFocused() && !win.isMinimized()),
      focusWindow: () => {
        const target = [...windows].find((win) => !win.isDestroyed())
        if (!target) return
        if (target.isMinimized()) target.restore()
        if (!target.isVisible()) target.show()
        target.focus()
      },
      emitInApp: emitNotification,
      emitOpen: emitNotificationOpen,
      iconPath,
      nativeAdapter: {
        isSupported: () => Notification.isSupported(),
        create: (options) => {
          const native = new Notification({
            title: options.title,
            body: options.body,
            icon: options.icon,
            silent: options.silent,
          })
          return {
            onClick: (handler) => native.on('click', handler),
            onClose: (handler) => native.on('close', handler),
            show: () => native.show(),
            close: () => native.close(),
          }
        },
      },
    })
    runs = new Runs(
      store,
      app.getPath('userData'),
      changed,
      () => secrets.getLocalApiKey(),
      async (run) => {
        const realRoot = await fs.realpath(rootFor({ projectId: run.projectId }))
        return !repositoryLocks.has(realRoot)
      },
      (payload) => notifications.notifyRun(payload),
    )
    bots = new BotManager({
      store,
      runs,
      changed,
      emitBotEvent,
      canRunInProject: async (projectId) => {
        const realRoot = await fs.realpath(rootFor({ projectId }))
        return !repositoryLocks.has(realRoot)
      },
      notifyNative: (info) => {
        const settings = store.settings().notifications
        if (settings && !settings.nativeNotifications) return
        if (!Notification.isSupported()) return
        const native = new Notification({
          title: info.title,
          body: info.body,
          icon: iconPath,
          silent: !(settings?.soundEnabled ?? true),
        })
        native.on('click', () => {
          const target = [...windows].find((win) => !win.isDestroyed())
          if (target) {
            if (target.isMinimized()) target.restore()
            if (!target.isVisible()) target.show()
            target.focus()
          }
          if (info.runId) {
            emitNotificationOpen({ projectId: info.projectId, runId: info.runId })
          }
        })
        native.show()
      },
    })
    bots.startScheduler()
    terminals = new Terminals(emitTerminal)
    speech = new SpeechService(app.getPath('userData'), emitSpeech, {
      modelProfile: store.settings().speechModel ?? 'turbo',
    })
    ipcMain.handle('tera:call', async (event, operation: Operation, raw: unknown) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      if (!window || !windows.has(window) || event.senderFrame !== window.webContents.mainFrame)
        throw new Error('Origem IPC inválida.')
      if (!Object.hasOwn(schemas, operation)) throw new Error('Operação desconhecida.')
      return handle(operation, schemas[operation].parse(raw), window)
    })
    ipcMain.on('tera:confirm-close', (event) => {
      const window = BrowserWindow.fromWebContents(event.sender)
      if (window && windows.has(window) && event.senderFrame === window.webContents.mainFrame) {
        closeAllowed.add(window.id)
        window.close()
      }
    })
    await createWindow()
  })
  .catch((error) => {
    dialog.showErrorBox('Tera não pôde iniciar', error.message)
    app.exit(1)
  })
app.on('window-all-closed', () => app.quit())
app.on('before-quit', (event) => {
  if (windows.size) {
    event.preventDefault()
    for (const window of windows) window.close()
  }
})
app.on('will-quit', () => {
  clearTimeout(dataTimer)
  bots?.stopScheduler()
  notifications?.close()
  terminals?.closeAll()
  runs?.close()
  for (const entry of watchers.values()) {
    clearTimeout(entry.timer)
    void entry.watcher.close()
  }
  store?.close()
})
