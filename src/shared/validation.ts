import { z } from 'zod'
import { isValidCron } from './cron'
import type { Operation } from './types'
const id = z.string().min(1).max(100)
const path = z.string().max(4096)
const provider = z.enum(['codex', 'antigravity', 'opencode', 'claude', 'local'])
const localBaseUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    if (!value) return true
    try {
      const parsed = new URL(value)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }, 'URL do servidor local inválida. Use http:// ou https://.')
const context = z.object({ projectId: id, runId: id.optional() })
const run = z.object({ runId: id })
const attachmentInput = z.object({
  name: z.string().trim().min(1).max(255),
  mediaType: z.string().trim().max(120),
  dataUrl: z
    .string()
    .min(1)
    .max(22_000_000)
    .refine((value) => /^data:[^;,]*;base64,[A-Za-z0-9+/=\s]+$/.test(value), 'Anexo inválido'),
})
const attachments = z.array(attachmentInput).max(10).optional()
const branch = z
  .string()
  .min(1)
  .max(200)
  .regex(/^(?!-)[A-Za-z0-9_][A-Za-z0-9_./-]*$/)
const revision = z.string().regex(/^[a-f0-9]{64}$/)
const dueDate = z
  .string()
  .refine(
    (s) =>
      !s ||
      (/^\d{4}-\d{2}-\d{2}$/.test(s) &&
        Number.isFinite(Date.parse(s)) &&
        new Date(s).toISOString().slice(0, 10) === s),
    'Prazo inválido',
  )
export const schemas: Record<Operation, z.ZodType> = {
  terminalProfiles: z.undefined(),
  terminalList: z.object({ projectId: id }),
  terminalCreate: z.object({
    projectId: id,
    profileId: z.string().min(1).max(60).optional(),
    cols: z.number().int().min(10).max(500),
    rows: z.number().int().min(4).max(200),
  }),
  terminalBuffer: z.object({ terminalId: id }),
  terminalWrite: z.object({ terminalId: id, data: z.string().max(65_536) }),
  terminalResize: z.object({
    terminalId: id,
    cols: z.number().int().min(10).max(500),
    rows: z.number().int().min(4).max(200),
  }),
  terminalClear: z.object({ terminalId: id }),
  terminalKill: z.object({ terminalId: id }),
  providerQuota: z.object({ provider }),
  systemMetrics: z.undefined(),
  repositoryState: z.object({ projectId: id }),
  githubState: z.object({ projectId: id }),
  githubOpen: z.object({ projectId: id, number: z.number().int().positive().optional() }),
  repositoryMutate: z.object({
    projectId: id,
    revision,
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('stage'), path: path.min(1) }),
      z.object({ kind: z.literal('unstage'), path: path.min(1) }),
      z.object({ kind: z.literal('createBranch'), branch }),
      z.object({ kind: z.literal('switchBranch'), branch }),
      z.object({ kind: z.literal('deleteBranch'), branch }),
      z.object({ kind: z.literal('commit'), message: z.string().trim().min(1).max(10000) }),
      z.object({ kind: z.literal('fetch') }),
      z.object({ kind: z.literal('pull') }),
      z.object({ kind: z.literal('push') }),
    ]),
  }),
  githubCreatePull: z.object({
    projectId: id,
    revision,
    repository: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
    base: branch,
    title: z.string().trim().min(1).max(200),
    body: z.string().max(50000),
  }),
  snapshot: z.undefined(),
  directoryRoots: z.undefined(),
  listDirectories: z.object({
    path: z.string().trim().min(1).max(4096),
    showHidden: z.boolean().optional(),
  }),
  openProject: z
    .object({
      path: z.string().trim().min(1).max(4096).optional(),
    })
    .optional(),
  providers: z.undefined(),
  installProvider: z.object({ provider }),
  connectProvider: z.object({ provider }),
  saveTask: z.object({
    id: id.optional(),
    projectId: id,
    title: z.string().trim().min(1).max(200),
    description: z.string().max(20000),
    status: z.enum(['todo', 'doing', 'review', 'done']),
    dueDate,
  }),
  deleteTask: z.object({ id }),
  settings: z.object({
    codexPath: path,
    antigravityPath: path,
    opencodePath: path.optional().default(''),
    claudePath: path.optional().default(''),
    localBaseUrl: localBaseUrl.optional().default(''),
    speechModel: z.enum(['turbo', 'small']).optional().default('turbo'),
    general: z
      .object({
        restoreSession: z.boolean(),
        confirmOnClose: z.boolean(),
        uiScale: z.enum(['compact', 'default', 'comfortable']),
        fileOpenBehavior: z.enum(['currentTab', 'newTab']),
        showSystemStatus: z.boolean().optional().default(true),
      })
      .optional(),
    providers: z
      .object({
        defaultProvider: z.union([provider, z.literal('')]),
        defaultModel: z.string().max(200),
        defaultEffort: z.string().max(40),
        hiddenProviders: z.array(provider).max(10),
        showQuotaIndicators: z.boolean(),
        quotaRefreshSeconds: z.number().int().min(15).max(600),
        autoStartLocalServer: z.boolean(),
        localTimeoutMs: z.number().int().min(5_000).max(600_000),
      })
      .optional(),
    agents: z
      .object({
        defaultAutonomy: z.enum(['approve', 'autonomous']),
        globalAllowedCommands: z.array(z.string().trim().min(1).max(1000)).max(200),
        globalBlockedCommands: z.array(z.string().trim().min(1).max(1000)).max(200),
        globalInstructions: z.string().max(20_000),
      })
      .optional(),
    editor: z
      .object({
        fontSize: z.number().int().min(10).max(24),
        fontFamily: z.string().max(300),
        lineHeight: z.number().int().min(14).max(40),
        fontLigatures: z.boolean(),
        tabSize: z.union([z.literal(2), z.literal(4), z.literal(8)]),
        insertSpaces: z.boolean(),
        wordWrap: z.enum(['on', 'off']),
        minimap: z.boolean(),
        lineNumbers: z.enum(['on', 'relative', 'off']),
        renderLineHighlight: z.enum(['line', 'all', 'gutter', 'none']),
        autoSave: z.enum(['off', 'afterDelay', 'onFocusChange']),
        autoSaveDelayMs: z.number().int().min(300).max(10_000),
        ignoredPatterns: z.array(z.string().trim().min(1).max(200)).max(200),
      })
      .optional(),
    terminal: z
      .object({
        defaultProfileId: z.string().max(60),
        fontSize: z.number().int().min(10).max(24),
        fontFamily: z.string().max(300),
        lineHeight: z.number().min(1).max(2),
        cursorStyle: z.enum(['bar', 'block', 'underline']),
        cursorBlink: z.boolean(),
        scrollback: z.number().int().min(500).max(50_000),
        copyOnSelection: z.boolean(),
        ctrlCBehavior: z.enum(['smart', 'sigint']),
      })
      .optional(),
    speech: z
      .object({
        model: z.enum(['turbo', 'small']),
        deviceId: z.string().max(256),
        language: z.enum(['pt-BR', 'en', 'auto']),
        insertMode: z.enum(['insert', 'replace']),
        autoSubmit: z.boolean(),
        customPrompt: z.string().max(2000),
      })
      .optional(),
    git: z
      .object({
        gitPath: path,
        ghPath: path,
        defaultPrBaseBranch: z.string().max(200),
        createPrAsDraft: z.boolean(),
        confirmBeforePush: z.boolean(),
        confirmBeforeDeleteBranch: z.boolean(),
        autoRefreshOnFocus: z.boolean(),
      })
      .optional(),
    notifications: z
      .object({
        inAppToasts: z.boolean(),
        nativeNotifications: z.boolean(),
        soundEnabled: z.boolean(),
        onlyWhenUnfocused: z.boolean(),
        events: z.object({
          waiting: z.boolean(),
          completed: z.boolean(),
          failed: z.boolean(),
        }),
      })
      .optional(),
    shortcuts: z
      .partialRecord(
        z.enum([
          'toggleTerminal',
          'saveFile',
          'newConversation',
          'toggleDictation',
          'openSettings',
          'closeTab',
          'nextTab',
          'prevTab',
        ]),
        z.string().trim().min(1).max(60),
      )
      .optional(),
  }),
  pickExecutable: z
    .object({
      title: z.string().trim().min(1).max(120).optional(),
    })
    .optional(),
  localApiKeyStatus: z.undefined(),
  setLocalApiKey: z.object({
    apiKey: z.string().trim().max(4096).nullable(),
  }),
  listFiles: context.extend({ path }),
  searchFiles: context.extend({ query: z.string().max(200) }),
  readFile: context.extend({ path }),
  saveFile: context.extend({
    path,
    text: z.string().max(2_000_000),
    revision: z.string().length(64),
  }),
  createFile: context.extend({ path: path.min(1), directory: z.boolean() }),
  renameFile: context.extend({ path: path.min(1), target: path.min(1) }),
  trashFile: context.extend({ path: path.min(1) }),
  gitStatus: z.object({ projectId: id }),
  startRun: z
    .object({
      projectId: id,
      taskId: id.optional(),
      provider,
      model: z.string().max(200),
      effort: z.string().max(40).optional(),
      autonomy: z.enum(['approve', 'autonomous']),
      prompt: z.string().trim().max(100000),
      attachments,
    })
    .refine(
      (data) => data.prompt.length > 0 || (data.attachments?.length ?? 0) > 0,
      'Informe uma mensagem ou anexe pelo menos um arquivo.',
    ),
  runDetails: run,
  sendMessage: run
    .extend({
      text: z.string().trim().max(100000),
      attachments,
    })
    .refine(
      (data) => data.text.length > 0 || (data.attachments?.length ?? 0) > 0,
      'Informe uma mensagem ou anexe pelo menos um arquivo.',
    ),
  enqueuePrompt: run
    .extend({
      text: z.string().trim().max(100000),
      attachments,
    })
    .refine(
      (data) => data.text.length > 0 || (data.attachments?.length ?? 0) > 0,
      'Informe uma mensagem ou anexe pelo menos um arquivo.',
    ),
  updateQueuedPrompt: run.extend({
    promptId: id,
    text: z.string().trim().max(100000),
    removeAttachmentIds: z.array(id).max(10).optional(),
  }),
  removeQueuedPrompt: run.extend({ promptId: id }),
  reorderQueuedPrompt: run.extend({
    promptId: id,
    direction: z.enum(['up', 'down']),
  }),
  clearQueue: run,
  setQueuePaused: run.extend({ paused: z.boolean() }),
  readAttachment: run.extend({ attachmentId: id }),
  openAttachment: run.extend({ attachmentId: id }),
  cancelRun: run,
  setModel: run.extend({
    model: z.string().min(1).max(200),
    effort: z.string().max(40).optional(),
  }),
  setAutonomy: run.extend({ autonomy: z.enum(['approve', 'autonomous']) }),
  removeAllowedCommand: run.extend({ pattern: z.string().trim().min(1).max(1000) }),
  approve: run.extend({ approvalId: id, optionId: z.string().min(1).max(200) }),
  answerQuestion: run.extend({
    questionId: id,
    action: z.enum(['submit', 'cancel']),
    answers: z
      .record(
        z.string().min(1).max(200),
        z.object({
          selectedOptionIds: z.array(z.string().min(1).max(200)).max(50),
          otherText: z.string().max(10000).optional(),
        }),
      )
      .optional(),
  }),
  diff: run,
  revealRun: run,
  transcribeAudio: z.object({
    pcmBase64: z
      .string()
      .min(4)
      .max(25_000_000)
      .regex(/^[A-Za-z0-9+/=\s]+$/, 'Áudio inválido.'),
    sampleRate: z.number().int().min(8000).max(48000),
    language: z.string().trim().min(2).max(40).optional(),
  }),
  setActiveContext: z.object({
    view: z
      .enum(['workspace', 'tasks', 'project', 'settings', 'github', 'file', 'task', 'startRun'])
      .optional(),
    projectId: id.optional(),
    runId: id.optional(),
  }),
  testNotification: z.undefined(),
  saveBot: z.object({
    id: id.optional(),
    projectId: id,
    name: z.string().trim().min(1).max(120),
    role: z.string().trim().max(120),
    description: z.string().trim().max(2000),
    instructions: z.string().max(20_000),
    avatar: z.object({
      shape: z.string().trim().min(1).max(40),
      color: z.string().trim().min(1).max(40),
      expression: z.string().trim().min(1).max(40),
    }),
    provider,
    model: z.string().max(200),
    effort: z.string().max(40).optional(),
    autonomy: z.enum(['approve', 'autonomous']),
    historyMode: z.enum(['isolated', 'continuous']),
    enabled: z.boolean(),
    memory: z.string().max(20_000).optional(),
    routines: z
      .array(
        z.object({
          id: id.optional(),
          name: z.string().trim().min(1).max(120),
          prompt: z.string().trim().min(1).max(50_000),
          cron: z
            .string()
            .trim()
            .min(1)
            .max(100)
            .refine((value) => isValidCron(value), 'Expressão cron inválida.'),
          enabled: z.boolean(),
          historyMode: z.enum(['isolated', 'continuous']).optional(),
        }),
      )
      .max(30),
  }),
  deleteBot: z.object({ botId: id }),
  cloneBot: z.object({
    botId: id,
    targetProjectId: id,
    name: z.string().trim().min(1).max(120).optional(),
  }),
  setBotEnabled: z.object({ botId: id, enabled: z.boolean() }),
  setAllBotsEnabled: z.object({ projectId: id, enabled: z.boolean() }),
  setBotRoutineEnabled: z.object({
    botId: id,
    routineId: id,
    enabled: z.boolean(),
  }),
  updateBotMemory: z.object({
    botId: id,
    memory: z.string().max(20_000),
  }),
  triggerBotRoutine: z.object({
    botId: id,
    routineId: id,
  }),
  sendBotMessage: z
    .object({
      botId: id,
      text: z.string().trim().max(100_000),
      attachments,
      newRun: z.boolean().optional(),
    })
    .refine(
      (data) => data.text.length > 0 || (data.attachments?.length ?? 0) > 0,
      'Informe uma mensagem ou anexe pelo menos um arquivo.',
    ),
  botLogs: z.object({ botId: id }),
}
