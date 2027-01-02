import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import type {
  Approval,
  ApprovalOption,
  ApprovalOptionKind,
  Autonomy,
  ModelOption,
  QuestionResponse,
  Run,
  RunEvent,
  UserQuestion,
} from '../../shared/types'
import {
  evaluateCommandPermission,
  extractCommandPattern,
} from '../../shared/permissions'
import {
  isImageAttachment,
  readAttachmentBase64,
  readAttachmentTextPreview,
  type ResolvedAttachment,
} from '../attachments'
import { JsonRpc } from './rpc'
import { spawnCommand, type Command } from './process'
import { normalizeModels } from './models'
import {
  extractAcpPermissionApproval,
  extractCodexFileChangeApproval,
} from './approval-diffs'
import {
  formatAcpElicitationContent,
  formatCodexUserInputResponse,
  parseAcpElicitationQuestions,
  parseCodexUserInputQuestions,
} from './questions'

const ALWAYS_COMMAND_OPTION_ID = '__terabyte_allow_command__'
const AUTONOMOUS_ACP_MODES = [
  'auto',
  'yolo',
  'auto-approve',
  'bypass',
  'bypassPermissions',
  'full-access',
  'dontAsk',
]
const APPROVE_ACP_MODES = ['default', 'ask', 'approve']

function truncatePattern(pattern: string, max = 40): string {
  return pattern.length > max ? `${pattern.slice(0, max - 1)}…` : pattern
}

function classifyAcpOptionKind(optionId: string, rawKind?: unknown, label?: string): ApprovalOptionKind {
  const kind = typeof rawKind === 'string' ? rawKind.toLowerCase() : ''
  const id = optionId.toLowerCase()
  const text = (label ?? '').toLowerCase()
  if (kind === 'allow_always' || id.includes('always')) return 'allow_always'
  if (kind === 'reject_once' || kind === 'reject_always' || /deny|reject|decline/.test(id))
    return 'deny'
  if (/cancel|abort/.test(id) || /cancel|abort/.test(text)) return 'cancel'
  if (kind === 'allow_once' || /allow|accept|approve/.test(id)) return 'allow_once'
  if (/neg|recus|rejeit|deny|reject|block/.test(text)) return 'deny'
  return 'allow_once'
}

export const PLATFORM_INSTRUCTIONS =
  'Você está no Tera, atuando diretamente no diretório do projeto. Leia e respeite AGENTS.md e as instruções locais do projeto. Trabalhe apenas na tarefa solicitada. Preserve alterações existentes do usuário. Não faça commit, merge ou push automaticamente. Responda em português brasileiro. Antes de implementar, alterar código ou tomar qualquer decisão que não esteja explicitamente definida pelo usuário ou verificável no projeto, entreviste o usuário de cabo a rabo até que ambos estejam completamente alinhados. Nada deve ficar em aberto ou ser assumido: diante de qualquer dúvida, ambiguidade ou decisão em aberto — seja de arquitetura, código, comportamento, interface, integrações, casos de borda ou qualquer outro detalhe — você DEVE perguntar ao usuário antes de agir, utilizando a ferramenta de perguntas estruturadas quando disponível.'

export function composePlatformInstructions(extra?: string): string {
  const trimmed = extra?.trim()
  if (!trimmed) return PLATFORM_INSTRUCTIONS
  return `${PLATFORM_INSTRUCTIONS}\n\nInstruções complementares do usuário:\n${trimmed}`
}

export interface AdapterHooks {
  event: (kind: RunEvent['kind'], text: string) => void
  approval: (approval: Approval, answer: (option: string) => void) => void
  question?: (question: UserQuestion, answer: (response: QuestionResponse) => void) => void
  remote: (id: string) => void
  status: (status: Run['status'], error?: string) => void
  allowedCommands?: () => string[]
  blockedCommands?: () => string[]
  extraInstructions?: () => string
}
export interface Adapter {
  models: ModelOption[]
  start(): Promise<void>
  send(text: string, attachments?: ResolvedAttachment[]): Promise<void>
  cancel(): Promise<void>
  setModel(model: string, effort?: string): Promise<void>
  setAutonomy(autonomy: Autonomy): Promise<void>
  close(): void
}
export class CodexAdapter implements Adapter {
  models: ModelOption[] = []
  private rpc: JsonRpc
  private threadId = ''
  private turnId = ''
  private streaming = new Map<string, string>()
  private fileChanges = new Map<string, Record<string, unknown>>()
  constructor(
    command: Command,
    private run: Run,
    private hooks: AdapterHooks,
  ) {
    this.rpc = new JsonRpc(spawnCommand(command, ['app-server'], run.worktree))
    this.rpc.on('closed', (error: Error) => hooks.status('failed', error.message))
    this.rpc.on('notification', (message) =>
      this.notification(message.method, message.params ?? {}),
    )
    this.rpc.on('request', (message) => this.request(message))
  }
  async start() {
    await this.rpc.request('initialize', {
      clientInfo: { name: 'terabyte', title: 'Tera', version: '0.1.0' },
      capabilities: {},
    })
    this.rpc.notify('initialized')
    const result = await this.rpc.request('model/list', {})
    this.models = normalizeModels(result.data ?? [])
    if (this.run.model && !this.models.some((m) => m.id === this.run.model))
      throw new Error('Modelo não oferecido pela CLI Codex instalada.')
    const hasBlockedCommands = (this.hooks.blockedCommands?.().length ?? 0) > 0
    const options = {
      cwd: this.run.worktree,
      ...(this.run.model ? { model: this.run.model } : {}),
      approvalPolicy:
        this.run.autonomy === 'autonomous' && !hasBlockedCommands ? 'never' : 'on-request',
      approvalsReviewer: 'user',
      sandbox: this.run.autonomy === 'autonomous' ? 'danger-full-access' : 'workspace-write',
      developerInstructions: composePlatformInstructions(this.hooks.extraInstructions?.()),
    }
    const response = await this.rpc.request(
      this.run.remoteId ? 'thread/resume' : 'thread/start',
      this.run.remoteId ? { ...options, threadId: this.run.remoteId } : options,
    )
    this.threadId = response.thread.id
    this.hooks.remote(this.threadId)
  }
  async send(text: string, attachments: ResolvedAttachment[] = []) {
    this.hooks.status('running')
    const input: Record<string, unknown>[] = []
    const fileNotes: string[] = []
    for (const attachment of attachments) {
      if (isImageAttachment(attachment.mediaType)) {
        input.push({ type: 'localImage', path: attachment.absolutePath })
      } else {
        const preview = await readAttachmentTextPreview(
          attachment.absolutePath,
          attachment.size,
          attachment.mediaType,
          attachment.name,
        )
        if (preview !== null) {
          fileNotes.push(
            `Arquivo anexado: ${attachment.name} (${attachment.mediaType}, ${attachment.size} bytes, caminho local: ${attachment.absolutePath})\n\`\`\`\n${preview}\n\`\`\``,
          )
        } else {
          fileNotes.push(
            `Arquivo anexado: ${attachment.name} (${attachment.mediaType}, ${attachment.size} bytes, caminho local: ${attachment.absolutePath})`,
          )
        }
      }
    }
    const baseText =
      text.trim() ||
      (attachments.length === 1 ? 'Analise o anexo enviado.' : 'Analise os anexos enviados.')
    const finalText = fileNotes.length ? `${baseText}\n\n${fileNotes.join('\n\n')}` : baseText
    input.push({ type: 'text', text: finalText })
    const result = await this.rpc.request('turn/start', {
      threadId: this.threadId,
      ...(this.run.model ? { model: this.run.model } : {}),
      ...(this.run.effort ? { effort: this.run.effort } : {}),
      input,
    })
    this.turnId = result.turn.id
  }
  private notification(method: string, p: any) {
    if (method === 'item/agentMessage/delta') {
      const key = p.itemId || 'message'
      this.streaming.set(key, (this.streaming.get(key) ?? '') + p.delta)
      this.hooks.event('assistant', `\u0000${key}\u0000${this.streaming.get(key)}`)
    }
    if (method === 'item/completed' && p.item?.type === 'agentMessage') {
      this.hooks.event(
        'assistant',
        `\u0000${p.item.id}\u0000${p.item.text || this.streaming.get(p.item.id) || ''}`,
      )
      this.streaming.delete(p.item.id)
    }
    if (
      ['item/started', 'item/completed'].includes(method) &&
      ['commandExecution', 'fileChange', 'mcpToolCall', 'webSearch'].includes(p.item?.type)
    ) {
      const item = p.item
      if (item.type === 'fileChange' && item.id) {
        if (method === 'item/started') this.fileChanges.set(item.id, item)
        else this.fileChanges.delete(item.id)
      }
      this.hooks.event(
        'tool',
        `${method === 'item/started' ? 'Iniciou' : 'Finalizou'}: ${item.type}\n${item.command || item.tool || (item.changes ? item.changes.map((c: any) => c.path).join('\n') : '')}${item.aggregatedOutput ? '\n' + item.aggregatedOutput.slice(-20000) : ''}`,
      )
    }
    if (method === 'item/updated' && p.item?.type === 'fileChange' && p.item.id) {
      this.fileChanges.set(p.item.id, p.item)
    }
    if (method === 'turn/started') this.turnId = p.turn.id
    if (method === 'turn/completed') {
      this.fileChanges.clear()
      this.hooks.status(
        p.turn.status === 'failed'
          ? 'failed'
          : p.turn.status === 'interrupted'
            ? 'cancelled'
            : 'completed',
        p.turn.error?.message,
      )
    }
    if (method === 'error') this.hooks.event('error', p.error?.message || 'Erro do Codex')
  }
  private request(message: any) {
    if (message.method === 'item/commandExecution/requestApproval') {
      const p = message.params ?? {}
      const command = typeof p.command === 'string' ? p.command : ''
      const evaluation = evaluateCommandPermission(
        command,
        this.run.autonomy,
        this.hooks.allowedCommands?.() ?? this.run.allowedCommands ?? [],
        this.hooks.blockedCommands?.() ?? [],
      )
      if (evaluation.decision === 'allow_autonomous') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (Acesso completo): ${command || 'comando'}`,
        )
        this.rpc.respond(message.id, { decision: 'accept' })
        return
      }
      if (evaluation.decision === 'allow_remembered') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (${evaluation.matchedAllowed}): ${command}`,
        )
        this.rpc.respond(message.id, { decision: 'accept' })
        return
      }
      const pattern = command ? extractCommandPattern(command) : null
      const alwaysOption: ApprovalOption = {
        id: 'acceptForSession',
        label: pattern
          ? `Sempre permitir "${truncatePattern(pattern)}"`
          : 'Sempre permitir nesta sessão',
        kind: 'allow_always',
        ...(pattern ? { rememberCommand: pattern } : {}),
      }
      const blockedNote = evaluation.matchedBlocked
        ? `Regra de bloqueio ativa (${evaluation.matchedBlocked}): aprovação manual obrigatória.`
        : ''
      this.hooks.approval(
        {
          id: randomUUID(),
          runId: this.run.id,
          kind: 'command',
          command: command || undefined,
          title: evaluation.matchedBlocked
            ? 'Comando bloqueado — aprovação obrigatória'
            : 'Permissão para executar comando',
          detail: [blockedNote, command, p.reason, p.cwd].filter(Boolean).join('\n'),
          options: [
            { id: 'accept', label: 'Permitir uma vez', kind: 'allow_once' },
            ...(evaluation.matchedBlocked ? [] : [alwaysOption]),
            { id: 'decline', label: 'Negar', kind: 'deny' },
            { id: 'cancel', label: 'Cancelar turno', kind: 'cancel' },
          ],
        },
        (option) => this.rpc.respond(message.id, { decision: option }),
      )
    } else if (message.method === 'item/fileChange/requestApproval') {
      const p = message.params ?? {}
      if (this.run.autonomy === 'autonomous') {
        this.hooks.event(
          'system',
          'Permissão concedida automaticamente (Acesso completo): alteração de arquivos',
        )
        this.rpc.respond(message.id, { decision: 'accept' })
        return
      }
      const fileOptions: ApprovalOption[] = [
        { id: 'accept', label: 'Permitir uma vez', kind: 'allow_once' },
        { id: 'acceptForSession', label: 'Sempre permitir edições nesta sessão', kind: 'allow_always' },
        { id: 'decline', label: 'Negar', kind: 'deny' },
        { id: 'cancel', label: 'Cancelar turno', kind: 'cancel' },
      ]
      const tracked = typeof p.itemId === 'string' ? this.fileChanges.get(p.itemId) : undefined
      void extractCodexFileChangeApproval(this.run.worktree, p, tracked)
        .then(({ title, detail, kind, diffs }) => {
          this.hooks.approval(
            {
              id: randomUUID(),
              runId: this.run.id,
              kind,
              title,
              detail,
              ...(diffs.length > 0 ? { diffs } : {}),
              options: fileOptions,
            },
            (option) => this.rpc.respond(message.id, { decision: option }),
          )
        })
        .catch(() => {
          this.hooks.approval(
            {
              id: randomUUID(),
              runId: this.run.id,
              kind: 'edit',
              title: 'Permissão para alterar arquivos',
              detail: [p.reason, p.cwd].filter(Boolean).join('\n'),
              options: fileOptions,
            },
            (option) => this.rpc.respond(message.id, { decision: option }),
          )
        })
    } else if (message.method === 'item/tool/requestUserInput') {
      const p = message.params ?? {}
      const questions = parseCodexUserInputQuestions(p)
      if (!this.hooks.question || questions.length === 0) {
        this.rpc.respond(message.id, { answers: {} })
        return
      }
      this.hooks.question(
        {
          id: randomUUID(),
          runId: this.run.id,
          title: 'Pergunta do Codex',
          questions,
        },
        (response) => {
          if (response.action === 'cancel') {
            this.rpc.respond(message.id, { answers: {} })
            return
          }
          this.rpc.respond(message.id, formatCodexUserInputResponse(questions, response.answers))
        },
      )
    } else {
      this.hooks.event(
        'system',
        `Solicitação não suportada: ${message.method}. Foi recusada; nenhuma permissão adicional foi concedida.`,
      )
      this.rpc.reject(message.id)
    }
  }
  async cancel() {
    if (this.turnId)
      await this.rpc
        .request('turn/interrupt', { threadId: this.threadId, turnId: this.turnId }, 5000)
        .catch(() => {})
    this.close()
  }
  async setModel(model: string, effort?: string) {
    const selected = this.models.find((m) => m.id === model)
    if (!selected) throw new Error('Modelo indisponível.')
    if (effort && selected.efforts?.length && !selected.efforts.includes(effort))
      throw new Error('Esforço indisponível para este modelo.')
    this.run.model = model
    this.run.effort = effort
  }
  async setAutonomy(autonomy: Autonomy) {
    this.run.autonomy = autonomy
  }
  close() {
    this.rpc.close()
  }
}

export class AcpAdapter implements Adapter {
  models: ModelOption[] = []
  private rpc: JsonRpc
  private sessionId = ''
  private text = ''
  private messageKey = ''
  private toolCalls = new Map<string, Record<string, unknown>>()
  private availableModes: { id: string }[] = []
  private promptCapabilities: { image?: boolean; embeddedContext?: boolean } = {}
  constructor(
    command: Command,
    private run: Run,
    private hooks: AdapterHooks,
    private options: { label: string; strictModes: boolean } = {
      label: 'Antigravity',
      strictModes: true,
    },
  ) {
    this.rpc = new JsonRpc(spawnCommand(command, ['acp'], run.worktree))
    this.rpc.on('closed', (error: Error) => hooks.status('failed', error.message))
    this.rpc.on('notification', ({ method, params }) => {
      if (method !== 'session/update') return
      const u = params.update
      if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') {
        this.text += u.content.text
        hooks.event('assistant', `\u0000${this.messageKey}\u0000${this.text}`)
      } else if (['tool_call', 'tool_call_update'].includes(u.sessionUpdate)) {
        if (typeof u.toolCallId === 'string') {
          const prev = this.toolCalls.get(u.toolCallId) ?? {}
          this.toolCalls.set(u.toolCallId, {
            ...prev,
            ...u,
            content: u.content ?? prev.content,
            locations: u.locations ?? prev.locations,
            rawInput: u.rawInput ?? prev.rawInput,
          })
          if (u.status === 'completed' || u.status === 'failed') {
            this.toolCalls.delete(u.toolCallId)
          }
        }
        hooks.event(
          'tool',
          `${u.title || u.toolCallId} · ${u.status || 'iniciando'}${
            u.content
              ? '\n' +
                u.content
                  .filter((c: any) => c.type === 'content' && c.content?.type === 'text')
                  .map((c: any) => c.content.text)
                  .join('\n')
                  .slice(-20000)
              : ''
          }`,
        )
      }
    })
    this.rpc.on('request', (message) => {
      if (message.method === 'elicitation/create') {
        const parsed = parseAcpElicitationQuestions(message.params ?? {})
        if (!this.hooks.question || !parsed) {
          this.rpc.respond(message.id, { action: 'cancel' })
          return
        }
        this.hooks.question(
          {
            id: randomUUID(),
            runId: run.id,
            title: `Pergunta do ${this.options.label}`,
            ...(parsed.description ? { description: parsed.description } : {}),
            questions: parsed.questions,
          },
          (response) => {
            if (response.action === 'cancel') {
              this.rpc.respond(message.id, { action: 'cancel' })
              return
            }
            this.rpc.respond(message.id, {
              action: 'accept',
              content: formatAcpElicitationContent(
                parsed.questions,
                parsed.fieldTypes,
                response.answers,
                parsed.otherKeys,
              ),
            })
          },
        )
        return
      }
      if (message.method !== 'session/request_permission') {
        this.rpc.reject(message.id)
        return
      }
      const p = message.params ?? {}
      const toolCallId =
        typeof p.toolCall?.toolCallId === 'string' ? p.toolCall.toolCallId : undefined
      const tracked = toolCallId ? this.toolCalls.get(toolCallId) : undefined
      const rawOptions: ApprovalOption[] = (p.options ?? []).map((o: any) => ({
        id: String(o.optionId),
        label: String(o.name ?? o.optionId),
        kind: classifyAcpOptionKind(String(o.optionId), o.kind, typeof o.name === 'string' ? o.name : undefined),
      }))
      const nativeAllowAlways = rawOptions.find((o) => o.kind === 'allow_always')
      const nativeAllowOnce = rawOptions.find((o) => o.kind === 'allow_once')
      const preferredAutoAllow = nativeAllowAlways ?? nativeAllowOnce

      if (this.run.autonomy === 'autonomous' && preferredAutoAllow) {
        hooks.event(
          'system',
          `Permissão concedida automaticamente (Acesso completo): ${p.toolCall?.title || 'ação do agente'}`,
        )
        this.rpc.respond(message.id, {
          outcome: { outcome: 'selected', optionId: preferredAutoAllow.id },
        })
        return
      }

      const buildOptions = (command?: string): ApprovalOption[] => {
        const pattern = command ? extractCommandPattern(command) : null
        if (!pattern || !preferredAutoAllow) return rawOptions
        if (nativeAllowAlways) {
          return rawOptions.map((opt) =>
            opt.id === nativeAllowAlways.id
              ? {
                  ...opt,
                  label: `Sempre permitir "${truncatePattern(pattern)}"`,
                  rememberCommand: pattern,
                }
              : opt,
          )
        }
        const synthetic: ApprovalOption = {
          id: ALWAYS_COMMAND_OPTION_ID,
          label: `Sempre permitir "${truncatePattern(pattern)}"`,
          kind: 'allow_always',
          rememberCommand: pattern,
        }
        const allowIdx = rawOptions.findIndex((o) => o.kind === 'allow_once')
        if (allowIdx === -1) return [synthetic, ...rawOptions]
        return [...rawOptions.slice(0, allowIdx + 1), synthetic, ...rawOptions.slice(allowIdx + 1)]
      }

      const answerPermission = (option: string) => {
        const resolvedId =
          option === ALWAYS_COMMAND_OPTION_ID && preferredAutoAllow
            ? (nativeAllowAlways ?? nativeAllowOnce)!.id
            : option
        this.rpc.respond(message.id, { outcome: { outcome: 'selected', optionId: resolvedId } })
      }

      void extractAcpPermissionApproval(run.worktree, p.toolCall, tracked)
        .then(({ title, detail, kind, command, diffs }) => {
          const evaluation = command
            ? evaluateCommandPermission(
                command,
                run.autonomy,
                this.hooks.allowedCommands?.() ?? this.run.allowedCommands ?? [],
                this.hooks.blockedCommands?.() ?? [],
              )
            : null
          if (evaluation?.decision === 'allow_autonomous' && preferredAutoAllow) {
            hooks.event('system', `Permissão concedida automaticamente (Acesso completo): ${command}`)
            this.rpc.respond(message.id, {
              outcome: { outcome: 'selected', optionId: (nativeAllowOnce ?? preferredAutoAllow).id },
            })
            return
          }
          if (evaluation?.decision === 'allow_remembered' && preferredAutoAllow) {
            hooks.event(
              'system',
              `Permissão concedida automaticamente (${evaluation.matchedAllowed}): ${command}`,
            )
            this.rpc.respond(message.id, {
              outcome: { outcome: 'selected', optionId: (nativeAllowOnce ?? preferredAutoAllow).id },
            })
            return
          }
          const matchedBlocked =
            evaluation?.decision === 'require_approval' ? evaluation.matchedBlocked : undefined
          const blockedNote = matchedBlocked
            ? `Regra de bloqueio ativa (${matchedBlocked}): aprovação manual obrigatória.`
            : ''
          hooks.approval(
            {
              id: randomUUID(),
              runId: run.id,
              kind,
              ...(command ? { command } : {}),
              title: matchedBlocked ? 'Comando bloqueado — aprovação obrigatória' : title,
              detail: [blockedNote, detail].filter(Boolean).join('\n'),
              ...(diffs.length > 0 ? { diffs } : {}),
              options: buildOptions(matchedBlocked ? undefined : command),
            },
            answerPermission,
          )
        })
        .catch(() => {
          hooks.approval(
            {
              id: randomUUID(),
              runId: run.id,
              kind: 'tool',
              title: p.toolCall?.title || `Permissão do ${this.options.label}`,
              detail: JSON.stringify(p.toolCall?.rawInput ?? {}, null, 2),
              options: rawOptions,
            },
            answerPermission,
          )
        })
    })
  }
  private resolveModeId(autonomy: Autonomy): string | undefined {
    const desired = autonomy === 'autonomous' ? AUTONOMOUS_ACP_MODES : APPROVE_ACP_MODES
    return this.availableModes.find((m) => desired.includes(m.id))?.id
  }
  async start() {
    const init = await this.rpc.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'terabyte', version: '0.1.0' },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        elicitation: { form: {} },
      },
    })
    if (init.protocolVersion !== 1) throw new Error('Versão ACP não suportada.')
    this.promptCapabilities = init.agentCapabilities?.promptCapabilities ?? {}
    if (this.run.remoteId && !init.agentCapabilities?.loadSession)
      throw new Error(
        `Esta versão da CLI ${this.options.label} não permite retomar sessões. Inicie uma nova execução.`,
      )
    const session = await this.rpc.request(this.run.remoteId ? 'session/load' : 'session/new', {
      cwd: this.run.worktree,
      mcpServers: [],
      ...(this.run.remoteId ? { sessionId: this.run.remoteId } : {}),
    })
    this.sessionId = this.run.remoteId || session.sessionId
    this.hooks.remote(this.sessionId)
    this.models = normalizeModels(session.models?.availableModels ?? [])
    if (this.run.model) {
      if (this.models.length > 0 && !this.models.some((m) => m.id === this.run.model))
        throw new Error(`Modelo não oferecido pela CLI ${this.options.label} instalada.`)
      await this.rpc.request('session/set_model', {
        sessionId: this.sessionId,
        modelId: this.run.model,
      })
    }
    this.availableModes = Array.isArray(session.modes?.availableModes)
      ? session.modes.availableModes
      : []
    const modeId =
      this.resolveModeId(this.run.autonomy) ??
      (this.run.autonomy === 'autonomous' ? this.resolveModeId('approve') : undefined)
    if (modeId) {
      await this.rpc.request('session/set_mode', { sessionId: this.sessionId, modeId })
    } else if (
      this.options.strictModes &&
      this.availableModes.length > 0 &&
      this.run.autonomy === 'approve'
    ) {
      throw new Error(
        `A CLI ${this.options.label} não anunciou o modo de permissão solicitado. Atualize a CLI ou selecione outro modo.`,
      )
    }
  }
  async send(text: string, attachments: ResolvedAttachment[] = []) {
    this.text = ''
    this.messageKey = randomUUID()
    this.hooks.status('running')
    const attachmentBlocks: Record<string, unknown>[] = []
    const fileNotes: string[] = []
    for (const attachment of attachments) {
      if (isImageAttachment(attachment.mediaType)) {
        if (this.promptCapabilities.image !== false) {
          const data = await readAttachmentBase64(attachment.absolutePath)
          attachmentBlocks.push({
            type: 'image',
            mimeType: attachment.mediaType,
            data,
          })
        } else {
          fileNotes.push(
            `Imagem anexada: ${attachment.name} (${attachment.mediaType}, caminho local: ${attachment.absolutePath})`,
          )
        }
      } else {
        const preview = await readAttachmentTextPreview(
          attachment.absolutePath,
          attachment.size,
          attachment.mediaType,
          attachment.name,
        )
        const fileUri = pathToFileURL(attachment.absolutePath).href
        if (preview !== null && this.promptCapabilities.embeddedContext) {
          attachmentBlocks.push({
            type: 'resource',
            resource: {
              uri: fileUri,
              mimeType: attachment.mediaType,
              text: preview,
            },
          })
        } else if (preview !== null) {
          fileNotes.push(
            `Arquivo anexado: ${attachment.name} (${attachment.mediaType}, ${attachment.size} bytes, caminho local: ${attachment.absolutePath})\n\`\`\`\n${preview}\n\`\`\``,
          )
        } else {
          attachmentBlocks.push({
            type: 'resource_link',
            uri: fileUri,
            name: attachment.name,
            mimeType: attachment.mediaType,
          })
          fileNotes.push(
            `Arquivo anexado: ${attachment.name} (${attachment.mediaType}, ${attachment.size} bytes, caminho local: ${attachment.absolutePath})`,
          )
        }
      }
    }
    const baseText =
      text.trim() ||
      (attachments.length === 1 ? 'Analise o anexo enviado.' : 'Analise os anexos enviados.')
    const userSection = fileNotes.length ? `${baseText}\n\n${fileNotes.join('\n\n')}` : baseText
    const response = await this.rpc.request(
      'session/prompt',
      {
        sessionId: this.sessionId,
        prompt: [
          {
            type: 'text',
            text: `${composePlatformInstructions(this.hooks.extraInstructions?.())}\n\nSolicitação do usuário:\n${userSection}`,
          },
          ...attachmentBlocks,
        ],
      },
      0,
    )
    this.toolCalls.clear()
    this.hooks.status(response.stopReason === 'cancelled' ? 'cancelled' : 'completed')
  }
  async cancel() {
    try {
      this.rpc.notify('session/cancel', { sessionId: this.sessionId })
    } finally {
      this.close()
    }
  }
  async setModel(model: string, effort?: string) {
    if (!this.models.some((m) => m.id === model)) throw new Error('Modelo indisponível.')
    await this.rpc.request('session/set_model', { sessionId: this.sessionId, modelId: model })
    this.run.model = model
    this.run.effort = effort
  }
  async setAutonomy(autonomy: Autonomy) {
    this.run.autonomy = autonomy
    const modeId =
      this.resolveModeId(autonomy) ??
      (autonomy === 'autonomous' ? this.resolveModeId('approve') : undefined)
    if (modeId && this.sessionId) {
      await this.rpc.request('session/set_mode', { sessionId: this.sessionId, modeId })
    }
  }
  close() {
    this.rpc.close()
  }
}

export class AntigravityAdapter extends AcpAdapter {
  constructor(command: Command, run: Run, hooks: AdapterHooks) {
    super(command, run, hooks, { label: 'Antigravity', strictModes: true })
  }
}

export class OpenCodeAdapter extends AcpAdapter {
  constructor(command: Command, run: Run, hooks: AdapterHooks) {
    super(command, run, hooks, { label: 'OpenCode', strictModes: false })
  }
}
