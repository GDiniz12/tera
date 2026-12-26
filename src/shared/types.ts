export type Provider = 'codex' | 'antigravity'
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
export interface Run {
  id: string
  projectId: string
  taskId?: string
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
}
export interface RunEvent {
  id: string
  runId: string
  kind: 'user' | 'assistant' | 'tool' | 'system' | 'error'
  text: string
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
export interface Settings {
  codexPath: string
  antigravityPath: string
}
export interface Snapshot {
  projects: Project[]
  tasks: Task[]
  runs: Run[]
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
export interface ProviderInfo {
  source?: 'desktop' | 'cli' | 'custom'
  desktop?: DesktopDiscovery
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
export interface Operations {
  providerQuota: { input: { provider: Provider }; output: ProviderQuota }
  repositoryState: { input: { projectId: string }; output: RepositoryState }
  repositoryMutate: { input: RepositoryMutation; output: boolean }
  githubState: { input: { projectId: string }; output: GitHubState }
  githubCreatePull: { input: PullRequestInput; output: number | null }
  githubOpen: { input: { projectId: string; number?: number }; output: void }
  snapshot: { input: undefined; output: Snapshot }
  openProject: { input: undefined; output: Project | null }
  saveTask: { input: Omit<Task, 'id' | 'createdAt'> & { id?: string }; output: Task }
  deleteTask: { input: { id: string }; output: void }
  settings: { input: Settings; output: void }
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
    }
    output: Run
  }
  runDetails: { input: { runId: string }; output: RunDetails }
  sendMessage: { input: { runId: string; text: string }; output: void }
  cancelRun: { input: { runId: string }; output: void }
  setModel: { input: { runId: string; model: string; effort?: string }; output: void }
  setAutonomy: { input: { runId: string; autonomy: Autonomy }; output: void }
  removeAllowedCommand: { input: { runId: string; pattern: string }; output: void }
  approve: { input: { runId: string; approvalId: string; optionId: string }; output: void }
  diff: { input: { runId: string }; output: string }
  revealRun: { input: { runId: string }; output: void }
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
  onCloseRequested(callback: () => void): () => void
  confirmClose(): void
}
declare global {
  interface Window {
    tera: DesktopAPI
  }
}
