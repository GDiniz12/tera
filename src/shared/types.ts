export type Provider = 'codex' | 'antigravity' | 'opencode' | 'claude' | 'local'
export const ALL_PROVIDERS: readonly Provider[] = [
  'antigravity',
  'codex',
  'claude',
  'opencode',
  'local',
] as const
export interface QuotaWindow {
  id: string
  group: string
  label: string
  minutes: number | null
  remainingPercent: number
  resetsAt: string | null
}
export interface ProviderQuota {
  windows: QuotaWindow[]
  checkedAt: string
  status: 'available' | 'unavailable'
}
export interface SystemDiskMetrics {
  mount: string
  label: string
  usedBytes: number
  totalBytes: number
  freeBytes: number
  usagePercent: number
}
export interface SystemMetrics {
  cpu: {
    usagePercent: number
    cores: number
  }
  memory: {
    usedBytes: number
    totalBytes: number
    freeBytes: number
    usagePercent: number
  }
  disks: SystemDiskMetrics[]
  collectedAt: string
}
export type Autonomy = 'approve' | 'autonomous'
export type TaskStatus = 'todo' | 'doing' | 'review' | 'done'
export const taskLabels: Record<TaskStatus, string> = {
  todo: 'A fazer',
  doing: 'Em andamento',
  review: 'Em revisão',
  done: 'Concluído',
}
export interface Project {
  id: string
  name: string
  path: string
  createdAt: string
}
export interface DirectoryShortcut {
  id: string
  label: string
  path: string
  kind: 'home' | 'desktop' | 'documents' | 'drive' | 'wsl'
  distro?: string
  isDefault?: boolean
  state?: string
}
export interface DirectoryEntry {
  name: string
  path: string
  hidden: boolean
}
export interface DirectoryListing {
  path: string
  parentPath: string | null
  displayPath: string
  wslDistro?: string
  wslLinuxPath?: string
  entries: DirectoryEntry[]
}
export interface DirectoryRoots {
  windows: DirectoryShortcut[]
  wsl: DirectoryShortcut[]
  defaultPath: string
}
export interface Task {
  id: string
  projectId: string
  title: string
  description: string
  status: TaskStatus
  dueDate: string
  createdAt: string
}
export interface ModelOption {
  id: string
  name: string
  efforts?: string[]
  defaultEffort?: string
}
export interface ActiveTurnTiming {
  userEventId?: string
  startedAt: string
  pausedAt?: string
  pausedMs: number
}
export interface CompletedTurnTiming {
  userEventId?: string
  assistantEventId?: string
  startedAt: string
  completedAt: string
  durationMs: number
  status: 'completed' | 'failed' | 'cancelled' | 'interrupted'
}
export interface QueuedPrompt {
  id: string
  text: string
  attachments?: RunAttachment[]
  createdAt: string
}
export interface Run {
  id: string
  projectId: string
  taskId?: string
  botId?: string
  routineId?: string
  trigger?: 'user' | 'cron' | 'manual'
  title: string
  provider: Provider
  model: string
  effort?: string
  autonomy: Autonomy
  allowedCommands?: string[]
  status: 'starting' | 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled' | 'interrupted'
  worktree: string
  branch: string
  baseCommit: string
  remoteId?: string
  createdAt: string
  error?: string
  activeTurn?: ActiveTurnTiming
  turns?: CompletedTurnTiming[]
  queuedPrompts?: QueuedPrompt[]
  queuePaused?: boolean
}
export interface BotAvatarConfig {
  shape: string
  color: string
  expression: string
}
export type BotHistoryMode = 'isolated' | 'continuous'
export interface BotRoutine {
  id: string
  name: string
  prompt: string
  cron: string
  enabled: boolean
  historyMode?: BotHistoryMode
  lastTriggeredAt?: string
  lastStatus?: 'running' | 'completed' | 'failed' | 'skipped'
  lastError?: string
  lastRunId?: string
}
export interface BotRoutineLog {
  id: string
  botId: string
  routineId?: string
  routineName?: string
  trigger: 'cron' | 'manual'
  status: 'started' | 'completed' | 'failed' | 'skipped'
  runId?: string
  message?: string
  createdAt: string
}
export interface Bot {
  id: string
  projectId: string
  name: string
  role: string
  description: string
  instructions: string
  avatar: BotAvatarConfig
  provider: Provider
  model: string
  effort?: string
  autonomy: Autonomy
  historyMode: BotHistoryMode
  enabled: boolean
  memory: string
  routines: BotRoutine[]
  primaryRunId?: string
  createdAt: string
  updatedAt: string
}
export type BotEvent = {
  type: 'started' | 'waiting' | 'completed' | 'failed' | 'skipped'
  botId: string
  botName: string
  projectId: string
  routineId?: string
  routineName?: string
  runId?: string
  message?: string
}
export interface AttachmentInput {
  name: string
  mediaType: string
  dataUrl: string
}
export interface RunAttachment {
  id: string
  name: string
  mediaType: string
  size: number
  storedName: string
}
export interface RunEvent {
  id: string
  runId: string
  kind: 'user' | 'assistant' | 'tool' | 'system' | 'error'
  text: string
  attachments?: RunAttachment[]
  createdAt: string
}
export type ApprovalKind = 'edit' | 'command' | 'tool'
export interface ApprovalDiffFile {
  path: string
  changeType: 'create' | 'modify' | 'delete'
  patch?: string
  oldText?: string
  newText?: string
  startLine?: number
}
export type ApprovalOptionKind = 'allow_once' | 'allow_always' | 'deny' | 'cancel'
export interface ApprovalOption {
  id: string
  label: string
  kind?: ApprovalOptionKind
  rememberCommand?: string
}
export interface Approval {
  id: string
  runId: string
  title: string
  detail: string
  kind?: ApprovalKind
  command?: string
  diffs?: ApprovalDiffFile[]
  options: ApprovalOption[]
}
export interface QuestionOption {
  id: string
  label: string
  description?: string
}
export interface QuestionItem {
  id: string
  header?: string
  question: string
  options: QuestionOption[]
  multiSelect?: boolean
  allowOther?: boolean
  required?: boolean
  secret?: boolean
  placeholder?: string
}
export interface UserQuestion {
  id: string
  runId: string
  title?: string
  description?: string
  questions: QuestionItem[]
}
export interface QuestionAnswer {
  selectedOptionIds: string[]
  otherText?: string
}
export type QuestionResponse =
  | { action: 'submit'; answers: Record<string, QuestionAnswer> }
  | { action: 'cancel' }
export type SpeechModelProfile = 'turbo' | 'small'
export type SpeechLanguage = 'pt-BR' | 'en' | 'auto'
export type UiScale = 'compact' | 'default' | 'comfortable'
export type FileOpenBehavior = 'currentTab' | 'newTab'
export type ShortcutAction =
  | 'toggleTerminal'
  | 'saveFile'
  | 'newConversation'
  | 'toggleDictation'
  | 'openSettings'
  | 'closeTab'
  | 'nextTab'
  | 'prevTab'

export interface GeneralSettings {
  restoreSession: boolean
  confirmOnClose: boolean
  uiScale: UiScale
  fileOpenBehavior: FileOpenBehavior
  showSystemStatus: boolean
}

export interface ProviderSettings {
  defaultProvider: Provider | ''
  defaultModel: string
  defaultEffort: string
  hiddenProviders: Provider[]
  showQuotaIndicators: boolean
  quotaRefreshSeconds: number
  autoStartLocalServer: boolean
  localTimeoutMs: number
}

export interface AgentSettings {
  defaultAutonomy: Autonomy
  globalAllowedCommands: string[]
  globalBlockedCommands: string[]
  globalInstructions: string
}

export interface EditorSettings {
  fontSize: number
  fontFamily: string
  lineHeight: number
  fontLigatures: boolean
  tabSize: 2 | 4 | 8
  insertSpaces: boolean
  wordWrap: 'on' | 'off'
  minimap: boolean
  lineNumbers: 'on' | 'relative' | 'off'
  renderLineHighlight: 'line' | 'all' | 'gutter' | 'none'
  autoSave: 'off' | 'afterDelay' | 'onFocusChange'
  autoSaveDelayMs: number
  ignoredPatterns: string[]
}

export interface TerminalSettings {
  defaultProfileId: string
  fontSize: number
  fontFamily: string
  lineHeight: number
  cursorStyle: 'bar' | 'block' | 'underline'
  cursorBlink: boolean
  scrollback: number
  copyOnSelection: boolean
  ctrlCBehavior: 'smart' | 'sigint'
}

export interface SpeechSettings {
  model: SpeechModelProfile
  deviceId: string
  language: SpeechLanguage
  insertMode: 'insert' | 'replace'
  autoSubmit: boolean
  customPrompt: string
}

export interface GitSettings {
  gitPath: string
  ghPath: string
  defaultPrBaseBranch: string
  createPrAsDraft: boolean
  confirmBeforePush: boolean
  confirmBeforeDeleteBranch: boolean
  autoRefreshOnFocus: boolean
}

export interface NotificationSettings {
  inAppToasts: boolean
  nativeNotifications: boolean
  soundEnabled: boolean
  onlyWhenUnfocused: boolean
  events: {
    waiting: boolean
    completed: boolean
    failed: boolean
  }
}

export interface LocalApiKeyStatus {
  configured: boolean
  source: 'safeStorage' | 'env' | 'none'
  encryptionAvailable: boolean
}

export interface Settings {
  codexPath: string
  antigravityPath: string
  opencodePath: string
  claudePath: string
  localBaseUrl: string
  speechModel?: SpeechModelProfile
  general?: GeneralSettings
  providers?: ProviderSettings
  agents?: AgentSettings
  editor?: EditorSettings
  terminal?: TerminalSettings
  speech?: SpeechSettings
  git?: GitSettings
  notifications?: NotificationSettings
  shortcuts?: Partial<Record<ShortcutAction, string>>
}
export interface Snapshot {
  projects: Project[]
  tasks: Task[]
  runs: Run[]
  bots: Bot[]
  settings: Settings
}
export interface FileEntry {
  name: string
  path: string
  directory: boolean
}
export interface FileDocument {
  path: string
  text: string
  revision: string
  binary: boolean
}
export interface DesktopDiscovery {
  status: 'detected' | 'not-found' | 'unsupported' | 'error'
  packageName?: string
  version?: string
  runtimePath?: string
}
export type LocalRuntimeId =
  | 'ollama'
  | 'lmstudio'
  | 'llamacpp'
  | 'vllm'
  | 'jan'
  | 'gpt4all'
  | 'custom'
export interface LocalRuntimeDetection {
  id: LocalRuntimeId
  label: string
  status: 'running' | 'installed'
  url?: string
  version?: string
  models: string[]
  activeModels?: string[]
  installedPath?: string
}
export interface LocalDiscovery {
  status: 'running' | 'installed-stopped' | 'not-found'
  activeRuntime?: string
  runtimes: LocalRuntimeDetection[]
  installedModels: string[]
}
export interface ProviderInfo {
  source?: 'desktop' | 'cli' | 'custom' | 'local-server'
  desktop?: DesktopDiscovery
  local?: LocalDiscovery
  provider: Provider
  available: boolean
  version: string
  path: string
  error?: string
  models: ModelOption[]
  connected?: boolean
  accountLabel?: string
}
export interface RunDetails {
  run: Run
  events: RunEvent[]
  approvals: Approval[]
  questions: UserQuestion[]
  models: ModelOption[]
}
export type Context = { projectId: string; runId?: string }
export interface RepositoryState {
  branch: string
  head: string
  revision: string
  branches: string[]
  files: { path: string; index: string; working: string }[]
  stagedDiff: string
  repository: string | null
}
export interface GitHubState {
  available: boolean
  login?: string
  error?: string
  defaultBranch?: string
  pulls: {
    number: number
    title: string
    state: string
    isDraft: boolean
    headRefName: string
    baseRefName: string
    author: { login: string } | null
  }[]
}
export type RepositoryAction =
  | { kind: 'stage'; path: string }
  | { kind: 'unstage'; path: string }
  | { kind: 'createBranch' | 'switchBranch' | 'deleteBranch'; branch: string }
  | { kind: 'commit'; message: string }
  | { kind: 'fetch' | 'pull' | 'push' }
export type RepositoryMutation = { projectId: string; revision: string; action: RepositoryAction }
export type PullRequestInput = {
  projectId: string
  revision: string
  repository: string
  base: string
  title: string
  body: string
}
export type TabTarget = {
  view: 'workspace' | 'tasks' | 'project' | 'settings' | 'github' | 'file' | 'task' | 'startRun'
  projectId?: string
  runId?: string
  path?: string
  taskId?: string
  dueDate?: string
}
export type RunNotificationKind = 'completed' | 'approval' | 'question'
export interface RunNotificationEvent {
  id: string
  kind: RunNotificationKind
  runId: string
  projectId: string
  projectName: string
  runTitle: string
  title: string
  body: string
  detail?: string
  createdAt: string
}
export interface NotificationNavigationTarget {
  projectId: string
  runId: string
}
export interface ActiveContextInput {
  view?: TabTarget['view']
  projectId?: string
  runId?: string
}
export interface NotificationTestResult {
  delivered: boolean
  reason?: string
}
export type TerminalEvent =
  | { type: 'data'; terminalId: string; data: string }
  | { type: 'exit'; terminalId: string; exitCode: number; signal?: number }
export type SpeechEvent =
  | { type: 'downloading'; progress: number; file?: string; stage?: 'engine' | 'model' }
  | { type: 'loading' }
  | { type: 'ready' }
  | { type: 'transcribing' }
  | { type: 'error'; message: string }
export interface TerminalProfile {
  id: string
  name: string
  isDefault: boolean
}
export interface TerminalSession {
  id: string
  projectId: string
  profileId: string
  title: string
  cwd: string
  pid: number
  status: 'running' | 'exited'
  exitCode?: number
  createdAt: string
}
export interface Operations {
  terminalProfiles: { input: undefined; output: TerminalProfile[] }
  terminalList: { input: { projectId: string }; output: TerminalSession[] }
  terminalCreate: {
    input: { projectId: string; profileId?: string; cols: number; rows: number }
    output: TerminalSession
  }
  terminalBuffer: { input: { terminalId: string }; output: string }
  terminalWrite: { input: { terminalId: string; data: string }; output: void }
  terminalResize: { input: { terminalId: string; cols: number; rows: number }; output: void }
  terminalClear: { input: { terminalId: string }; output: void }
  terminalKill: { input: { terminalId: string }; output: void }
  providerQuota: { input: { provider: Provider }; output: ProviderQuota }
  systemMetrics: { input: undefined; output: SystemMetrics }
  repositoryState: { input: { projectId: string }; output: RepositoryState }
  repositoryMutate: { input: RepositoryMutation; output: boolean }
  githubState: { input: { projectId: string }; output: GitHubState }
  githubCreatePull: { input: PullRequestInput; output: number | null }
  githubOpen: { input: { projectId: string; number?: number }; output: void }
  snapshot: { input: undefined; output: Snapshot }
  directoryRoots: { input: undefined; output: DirectoryRoots }
  listDirectories: { input: { path: string; showHidden?: boolean }; output: DirectoryListing }
  openProject: { input: { path?: string } | undefined; output: Project | null }
  saveTask: { input: Omit<Task, 'id' | 'createdAt'> & { id?: string }; output: Task }
  deleteTask: { input: { id: string }; output: void }
  settings: { input: Settings; output: void }
  pickExecutable: { input: { title?: string } | undefined; output: string | null }
  localApiKeyStatus: { input: undefined; output: LocalApiKeyStatus }
  setLocalApiKey: { input: { apiKey: string | null }; output: LocalApiKeyStatus }
  providers: { input: undefined; output: ProviderInfo[] }
  installProvider: { input: { provider: Provider }; output: ProviderInfo[] }
  connectProvider: { input: { provider: Provider }; output: void }
  listFiles: { input: Context & { path: string }; output: FileEntry[] }
  searchFiles: { input: Context & { query: string }; output: FileEntry[] }
  readFile: { input: Context & { path: string }; output: FileDocument }
  saveFile: {
    input: Context & { path: string; text: string; revision: string }
    output: FileDocument
  }
  createFile: { input: Context & { path: string; directory: boolean }; output: void }
  renameFile: { input: Context & { path: string; target: string }; output: void }
  trashFile: { input: Context & { path: string }; output: boolean }
  gitStatus: {
    input: { projectId: string }
    output: { ready: boolean; dirty: boolean; message: string }
  }
  startRun: {
    input: {
      projectId: string
      taskId?: string
      provider: Provider
      model: string
      effort?: string
      autonomy: Autonomy
      prompt: string
      attachments?: AttachmentInput[]
    }
    output: Run
  }
  runDetails: { input: { runId: string }; output: RunDetails }
  sendMessage: {
    input: { runId: string; text: string; attachments?: AttachmentInput[] }
    output: void
  }
  enqueuePrompt: {
    input: { runId: string; text: string; attachments?: AttachmentInput[] }
    output: QueuedPrompt
  }
  updateQueuedPrompt: {
    input: {
      runId: string
      promptId: string
      text: string
      removeAttachmentIds?: string[]
    }
    output: void
  }
  removeQueuedPrompt: { input: { runId: string; promptId: string }; output: void }
  reorderQueuedPrompt: {
    input: { runId: string; promptId: string; direction: 'up' | 'down' }
    output: void
  }
  clearQueue: { input: { runId: string }; output: void }
  setQueuePaused: { input: { runId: string; paused: boolean }; output: void }
  readAttachment: {
    input: { runId: string; attachmentId: string }
    output: { dataUrl: string; mediaType: string; name: string; size: number }
  }
  openAttachment: { input: { runId: string; attachmentId: string }; output: void }
  cancelRun: { input: { runId: string }; output: void }
  setModel: { input: { runId: string; model: string; effort?: string }; output: void }
  setAutonomy: { input: { runId: string; autonomy: Autonomy }; output: void }
  removeAllowedCommand: { input: { runId: string; pattern: string }; output: void }
  approve: { input: { runId: string; approvalId: string; optionId: string }; output: void }
  answerQuestion: {
    input: {
      runId: string
      questionId: string
      action: 'submit' | 'cancel'
      answers?: Record<string, QuestionAnswer>
    }
    output: void
  }
  diff: { input: { runId: string }; output: string }
  revealRun: { input: { runId: string }; output: void }
  transcribeAudio: {
    input: { pcmBase64: string; sampleRate: number; language?: string }
    output: { text: string }
  }
  setActiveContext: {
    input: ActiveContextInput
    output: void
  }
  testNotification: {
    input: undefined
    output: NotificationTestResult
  }
  saveBot: {
    input: {
      id?: string
      projectId: string
      name: string
      role: string
      description: string
      instructions: string
      avatar: BotAvatarConfig
      provider: Provider
      model: string
      effort?: string
      autonomy: Autonomy
      historyMode: BotHistoryMode
      enabled: boolean
      memory?: string
      routines: Array<{
        id?: string
        name: string
        prompt: string
        cron: string
        enabled: boolean
        historyMode?: BotHistoryMode
      }>
    }
    output: Bot
  }
  deleteBot: { input: { botId: string }; output: void }
  cloneBot: {
    input: { botId: string; targetProjectId: string; name?: string }
    output: Bot
  }
  setBotEnabled: { input: { botId: string; enabled: boolean }; output: Bot }
  setAllBotsEnabled: { input: { projectId: string; enabled: boolean }; output: void }
  setBotRoutineEnabled: {
    input: { botId: string; routineId: string; enabled: boolean }
    output: Bot
  }
  updateBotMemory: { input: { botId: string; memory: string }; output: Bot }
  triggerBotRoutine: { input: { botId: string; routineId: string }; output: Run | null }
  sendBotMessage: {
    input: {
      botId: string
      text: string
      attachments?: AttachmentInput[]
      newRun?: boolean
    }
    output: Run
  }
  botLogs: { input: { botId: string }; output: BotRoutineLog[] }
}
export type Operation = keyof Operations
export interface DesktopAPI {
  call<K extends Operation>(
    operation: K,
    input: Operations[K]['input'],
  ): Promise<Operations[K]['output']>
  onChange(
    callback: (event: { type: 'data' | 'run' | 'files'; runId?: string }) => void,
  ): () => void
  onTerminalEvent(callback: (event: TerminalEvent) => void): () => void
  onSpeechEvent(callback: (event: SpeechEvent) => void): () => void
  onNotification(callback: (event: RunNotificationEvent) => void): () => void
  onNotificationOpen(callback: (target: NotificationNavigationTarget) => void): () => void
  onBotEvent(callback: (event: BotEvent) => void): () => void
  onCloseRequested(callback: () => void): () => void
  confirmClose(): void
}
declare global {
  interface Window {
    tera: DesktopAPI
  }
}
