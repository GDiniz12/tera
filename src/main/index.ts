import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join, basename, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { installProvider } from './providers/install'
import { connectProvider } from './providers/auth'
import { readProviderQuota } from './providers/quota'
import { watch, type FSWatcher } from 'chokidar'
import { Store } from './store'
import { Runs } from './runs'
import { listFiles, readFile, saveFile, safePath, searchFiles } from './files'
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
import type { Context, Operation, Project, Run, Task } from '../shared/types'

const here = dirname(fileURLToPath(import.meta.url))
const windows = new Set<BrowserWindow>()
let store: Store
let runs: Runs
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
    case 'snapshot':
      return store.snapshot()
    case 'openProject': {
      const result = await dialog.showOpenDialog(window, {
        properties: ['openDirectory'],
        title: 'Abrir projeto no Tera',
      })
      if (result.canceled) return null
      const path = await fs.realpath(result.filePaths[0])
      const existing = store.all<Project>('projects').find((p) => p.path === path)
      const project =
        existing ||
        store.put('projects', {
          id: randomUUID(),
          name: basename(path),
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
      changed()
      return
    case 'providers':
      return runs.providers()
    case 'providerQuota':
      return readProviderQuota(
        input.provider,
        input.provider === 'codex' ? store.settings().codexPath : store.settings().antigravityPath,
      )
    case 'installProvider':
      await installProvider(input.provider)
      return runs.providers()
    case 'connectProvider':
      await connectProvider(
        input.provider,
        input.provider === 'codex' ? store.settings().codexPath : store.settings().antigravityPath,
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
      return listFiles(root, input.path)
    }
    case 'searchFiles':
      return searchFiles(rootFor(input), input.query)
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
      return runs.send(input.runId, input.text)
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
  window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) =>
    callback(false),
  )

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
app.setPath('userData', process.env.TERABYTE_DATA_DIR ?? join(app.getPath('appData'), 'terabyte'))
app
  .whenReady()
  .then(async () => {
    await fs.mkdir(app.getPath('userData'), { recursive: true })
    store = new Store(join(app.getPath('userData'), 'terabyte.sqlite'))
    runs = new Runs(store, app.getPath('userData'), changed)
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
  runs?.close()
  for (const entry of watchers.values()) {
    clearTimeout(entry.timer)
    void entry.watcher.close()
  }
  store?.close()
})
