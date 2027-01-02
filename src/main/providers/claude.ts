import { randomUUID } from 'node:crypto'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import type {
  ApprovalDiffFile,
  ApprovalOption,
  Autonomy,
  ModelOption,
  Run,
} from '../../shared/types'
import { evaluateCommandPermission, extractCommandPattern } from '../../shared/permissions'
import {
  isImageAttachment,
  readAttachmentBase64,
  readAttachmentTextPreview,
  type ResolvedAttachment,
} from '../attachments'
import { killTree, spawnCommand, type Command } from './process'
import {
  composePlatformInstructions,
  type Adapter,
  type AdapterHooks,
} from './adapters'
import { formatClaudeQuestionAnswers, parseClaudeQuestions } from './questions'

export const CLAUDE_MODELS: ModelOption[] = [
  {
    id: 'sonnet',
    name: 'Claude Sonnet',
    efforts: ['low', 'medium', 'high', 'max'],
    defaultEffort: 'medium',
  },
  {
    id: 'opus',
    name: 'Claude Opus',
    efforts: ['low', 'medium', 'high', 'max'],
    defaultEffort: 'high',
  },
  {
    id: 'haiku',
    name: 'Claude Haiku',
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
  },
]

function truncatePattern(pattern: string, max = 40): string {
  return pattern.length > max ? `${pattern.slice(0, max - 1)}…` : pattern
}

function toDisplayPath(worktree: string, filePath: string): string {
  const absolute = isAbsolute(filePath) ? filePath : resolve(worktree, filePath)
  const rel = relative(worktree, absolute)
  return rel && !rel.startsWith('..') && !isAbsolute(rel)
    ? rel.replaceAll('\\', '/')
    : filePath.replaceAll('\\', '/')
}

async function buildClaudeToolDiffs(
  worktree: string,
  toolName: string,
  input: Record<string, unknown>,
): Promise<ApprovalDiffFile[]> {
  const rawPath =
    typeof input.file_path === 'string'
      ? input.file_path
      : typeof input.path === 'string'
        ? input.path
        : ''
  if (!rawPath) return []
  const displayPath = toDisplayPath(worktree, rawPath)
  const absolute = isAbsolute(rawPath) ? rawPath : resolve(worktree, rawPath)

  if (toolName === 'Edit' || toolName === 'MultiEdit') {
    const oldText = typeof input.old_string === 'string' ? input.old_string : ''
    const newText = typeof input.new_string === 'string' ? input.new_string : ''
    if (!oldText && !newText) return []
    let startLine = 1
    try {
      const current = await fs.readFile(absolute, 'utf8')
      const idx = oldText ? current.indexOf(oldText) : -1
      if (idx >= 0) startLine = current.slice(0, idx).split('\n').length
    } catch {
      /* File may not exist yet or be unreadable. */
    }
    return [
      {
        path: displayPath,
        changeType: 'modify',
        oldText,
        newText,
        startLine,
      },
    ]
  }

  if (toolName === 'Write') {
    const newText = typeof input.content === 'string' ? input.content : ''
    let oldText = ''
    let existed: boolean
    try {
      oldText = await fs.readFile(absolute, 'utf8')
      existed = true
    } catch {
      existed = false
    }
    return [
      {
        path: displayPath,
        changeType: existed ? 'modify' : 'create',
        oldText,
        newText,
        startLine: 1,
      },
    ]
  }

  return []
}

function summarizeToolInput(toolName: string, input: Record<string, unknown>): string {
  if (typeof input.command === 'string' && input.command.trim()) return input.command.trim()
  if (typeof input.file_path === 'string' && input.file_path.trim()) return input.file_path.trim()
  if (typeof input.path === 'string' && input.path.trim()) return input.path.trim()
  if (typeof input.pattern === 'string' && input.pattern.trim()) return input.pattern.trim()
  const serialized = JSON.stringify(input)
  return serialized === '{}' ? toolName : serialized.slice(0, 500)
}

export class ClaudeAdapter implements Adapter {
  models: ModelOption[] = CLAUDE_MODELS
  private child: ChildProcessWithoutNullStreams | null = null
  private buffer = ''
  private stopped = false
  private sessionId = ''
  private messageKey = ''
  private streamText = ''
  private allowEditsForSession = false
  private turnResolve: (() => void) | null = null
  private turnReject: ((error: Error) => void) | null = null

  constructor(
    private command: Command,
    private run: Run,
    private hooks: AdapterHooks,
  ) {}

  async start(): Promise<void> {
    if (this.run.model && !this.models.some((m) => m.id === this.run.model)) {
      this.models = [...this.models, { id: this.run.model, name: this.run.model }]
    }
    this.spawnProcess()
  }

  private spawnProcess() {
    const args = [
      '--print',
      '--verbose',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--include-partial-messages',
      '--permission-prompt-tool',
      'stdio',
      '--permission-mode',
      this.run.autonomy === 'autonomous' ? 'bypassPermissions' : 'default',
      ...(this.run.autonomy === 'autonomous' ? ['--allow-dangerously-skip-permissions'] : []),
      ...(this.run.model ? ['--model', this.run.model] : []),
      ...(this.run.effort ? ['--effort', this.run.effort] : []),
      ...(this.run.remoteId ? ['--resume', this.run.remoteId] : []),
      '--append-system-prompt',
      composePlatformInstructions(this.hooks.extraInstructions?.()),
    ]
    const child = spawnCommand(this.command, args, this.run.worktree)
    this.child = child
    this.stopped = false
    this.buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.consume(chunk))
    // Drain stderr without persisting credentials or noise.
    child.stderr.on('data', () => {})
    child.stdin.on('error', () => this.handleClose(new Error('A conexão com o Claude Code foi encerrada.')))
    child.on('error', () =>
      this.handleClose(new Error('Não foi possível iniciar o Claude Code. Verifique o caminho da CLI.')),
    )
    child.on('exit', (code) => {
      this.handleClose(
        new Error(`O Claude Code encerrou a conexão (código ${code ?? 'sinal'}).`),
      )
    })
  }

  private handleClose(error: Error) {
    if (this.stopped) return
    this.stopped = true
    this.child = null
    if (this.turnReject) {
      const reject = this.turnReject
      this.turnResolve = null
      this.turnReject = null
      reject(error)
    } else {
      this.hooks.status('failed', error.message)
    }
  }

  private writeJson(payload: unknown) {
    if (this.stopped || !this.child) throw new Error('Claude Code desconectado. Retome a sessão.')
    this.child.stdin.write(JSON.stringify(payload) + '\n')
  }

  private consume(chunk: string) {
    this.buffer += chunk
    if (this.buffer.length > 8_000_000) {
      this.close()
      return
    }
    let index: number
    while ((index = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, index).trim()
      this.buffer = this.buffer.slice(index + 1)
      if (!line) continue
      let message: Record<string, any>
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      this.handleMessage(message)
    }
  }

  private handleMessage(message: Record<string, any>) {
    if (typeof message.session_id === 'string' && message.session_id && message.session_id !== this.sessionId) {
      this.sessionId = message.session_id
      this.hooks.remote(this.sessionId)
    }

    if (message.type === 'control_request') {
      void this.handleControlRequest(message)
      return
    }

    if (message.type === 'stream_event') {
      const event = message.event
      if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
        const delta = typeof event.delta.text === 'string' ? event.delta.text : ''
        if (delta) {
          this.streamText += delta
          this.hooks.event('assistant', `\u0000${this.messageKey}\u0000${this.streamText}`)
        }
      }
      return
    }

    if (message.type === 'assistant') {
      const content = Array.isArray(message.message?.content) ? message.message.content : []
      let fullText = ''
      for (const block of content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          fullText += block.text
        } else if (block?.type === 'tool_use') {
          const name = typeof block.name === 'string' ? block.name : 'ferramenta'
          const input =
            block.input && typeof block.input === 'object'
              ? (block.input as Record<string, unknown>)
              : {}
          this.hooks.event('tool', `Iniciou: ${name}\n${summarizeToolInput(name, input)}`)
        }
      }
      if (fullText && fullText.length >= this.streamText.length) {
        this.streamText = fullText
        this.hooks.event('assistant', `\u0000${this.messageKey}\u0000${this.streamText}`)
      }
      return
    }

    if (message.type === 'user') {
      const content = Array.isArray(message.message?.content) ? message.message.content : []
      for (const block of content) {
        if (block?.type === 'tool_result') {
          const output =
            typeof block.content === 'string'
              ? block.content
              : Array.isArray(block.content)
                ? block.content
                    .map((item: any) => (typeof item?.text === 'string' ? item.text : ''))
                    .filter(Boolean)
                    .join('\n')
                : ''
          if (output) {
            this.hooks.event('tool', `Resultado da ferramenta\n${output.slice(-20000)}`)
          }
        }
      }
      return
    }

    if (message.type === 'result') {
      const isError = Boolean(message.is_error) || message.subtype === 'error'
      const errorText =
        typeof message.result === 'string' && isError
          ? message.result
          : Array.isArray(message.errors) && message.errors.length
            ? message.errors.map(String).join('\n')
            : undefined
      if (!isError && typeof message.result === 'string' && message.result && !this.streamText) {
        this.streamText = message.result
        this.hooks.event('assistant', `\u0000${this.messageKey}\u0000${this.streamText}`)
      }
      this.hooks.status(isError ? 'failed' : 'completed', errorText)
      const resolveTurn = this.turnResolve
      this.turnResolve = null
      this.turnReject = null
      resolveTurn?.()
    }
  }

  private respondControl(requestId: string, response: Record<string, unknown>) {
    try {
      this.writeJson({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: requestId,
          response,
        },
      })
    } catch {
      /* Process already closed. */
    }
  }

  private async handleControlRequest(message: Record<string, any>) {
    const requestId = typeof message.request_id === 'string' ? message.request_id : ''
    const request = message.request ?? {}
    if (!requestId) return

    if (request.subtype !== 'can_use_tool') {
      this.writeJson({
        type: 'control_response',
        response: {
          subtype: 'error',
          request_id: requestId,
          error: 'Solicitação de controle não suportada pelo Tera.',
        },
      })
      return
    }

    const toolName = typeof request.tool_name === 'string' ? request.tool_name : 'ferramenta'
    const input =
      request.input && typeof request.input === 'object'
        ? (request.input as Record<string, unknown>)
        : {}

    if (toolName === 'AskUserQuestion') {
      const questions = parseClaudeQuestions(input)
      if (!this.hooks.question || questions.length === 0) {
        this.respondControl(requestId, {
          behavior: 'deny',
          message: 'Não foi possível exibir a pergunta ao usuário.',
        })
        return
      }
      this.hooks.question(
        {
          id: randomUUID(),
          runId: this.run.id,
          title: 'Pergunta do Claude',
          questions,
        },
        (response) => {
          if (response.action === 'cancel') {
            this.respondControl(requestId, {
              behavior: 'deny',
              message: 'O usuário pulou ou cancelou a pergunta.',
            })
            return
          }
          this.respondControl(requestId, {
            behavior: 'allow',
            updatedInput: {
              ...input,
              answers: formatClaudeQuestionAnswers(questions, response.answers),
            },
          })
        },
      )
      return
    }

    if (this.run.autonomy === 'autonomous') {
      this.hooks.event(
        'system',
        `Permissão concedida automaticamente (Acesso completo): ${toolName}`,
      )
      this.respondControl(requestId, { behavior: 'allow', updatedInput: input })
      return
    }

    const isCommand = toolName === 'Bash' || toolName === 'bash'
    const isEdit = toolName === 'Edit' || toolName === 'Write' || toolName === 'MultiEdit'
    const command = isCommand && typeof input.command === 'string' ? input.command : undefined

    if (isEdit && this.allowEditsForSession) {
      this.hooks.event('system', `Permissão concedida automaticamente (edições na sessão): ${toolName}`)
      this.respondControl(requestId, { behavior: 'allow', updatedInput: input })
      return
    }

    if (command) {
      const evaluation = evaluateCommandPermission(
        command,
        this.run.autonomy,
        this.hooks.allowedCommands?.() ?? this.run.allowedCommands ?? [],
        this.hooks.blockedCommands?.() ?? [],
      )
      if (evaluation.decision === 'allow_autonomous') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (Acesso completo): ${command}`,
        )
        this.respondControl(requestId, { behavior: 'allow', updatedInput: input })
        return
      }
      if (evaluation.decision === 'allow_remembered') {
        this.hooks.event(
          'system',
          `Permissão concedida automaticamente (${evaluation.matchedAllowed}): ${command}`,
        )
        this.respondControl(requestId, { behavior: 'allow', updatedInput: input })
        return
      }
    }

    const matchedBlocked =
      command
        ? (() => {
            const ev = evaluateCommandPermission(
              command,
              this.run.autonomy,
              [],
              this.hooks.blockedCommands?.() ?? [],
            )
            return ev.decision === 'require_approval' ? ev.matchedBlocked : undefined
          })()
        : undefined
    const diffs = isEdit ? await buildClaudeToolDiffs(this.run.worktree, toolName, input).catch(() => []) : []
    const pattern = command && !matchedBlocked ? extractCommandPattern(command) : null
    const options: ApprovalOption[] = [
      { id: 'allow', label: 'Permitir uma vez', kind: 'allow_once' },
      ...(command && pattern
        ? [
            {
              id: 'allow_always',
              label: `Sempre permitir "${truncatePattern(pattern)}"`,
              kind: 'allow_always' as const,
              rememberCommand: pattern,
            },
          ]
        : isEdit
          ? [
              {
                id: 'allow_always_edits',
                label: 'Sempre permitir edições nesta sessão',
                kind: 'allow_always' as const,
              },
            ]
          : []),
      { id: 'deny', label: 'Negar', kind: 'deny' },
      { id: 'cancel', label: 'Cancelar turno', kind: 'cancel' },
    ]

    const title = isCommand
      ? 'Permissão para executar comando'
      : isEdit
        ? 'Permissão para alterar arquivos'
        : `Permissão para ${toolName}`
    const detail = isCommand
      ? [command, typeof input.description === 'string' ? input.description : ''].filter(Boolean).join('\n')
      : summarizeToolInput(toolName, input)

    this.hooks.approval(
      {
        id: randomUUID(),
        runId: this.run.id,
        kind: isCommand ? 'command' : isEdit ? 'edit' : 'tool',
        ...(command ? { command } : {}),
        title,
        detail,
        ...(diffs.length > 0 ? { diffs } : {}),
        options,
      },
      (optionId) => {
        if (optionId === 'allow_always_edits') {
          this.allowEditsForSession = true
          this.respondControl(requestId, { behavior: 'allow', updatedInput: input })
        } else if (optionId === 'allow' || optionId === 'allow_always') {
          this.respondControl(requestId, { behavior: 'allow', updatedInput: input })
        } else if (optionId === 'cancel') {
          this.respondControl(requestId, {
            behavior: 'deny',
            message: 'Turno cancelado pelo usuário.',
            interrupt: true,
          })
        } else {
          this.respondControl(requestId, {
            behavior: 'deny',
            message: 'Permissão negada pelo usuário no Tera.',
          })
        }
      },
    )
  }

  async send(text: string, attachments: ResolvedAttachment[] = []): Promise<void> {
    if (this.stopped || !this.child) {
      this.spawnProcess()
    }
    this.messageKey = randomUUID()
    this.streamText = ''
    this.hooks.status('running')

    const contentBlocks: Record<string, unknown>[] = []
    const fileNotes: string[] = []
    for (const attachment of attachments) {
      if (isImageAttachment(attachment.mediaType)) {
        const data = await readAttachmentBase64(attachment.absolutePath)
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: attachment.mediaType,
            data,
          },
        })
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
    contentBlocks.unshift({ type: 'text', text: finalText })

    const turnDone = new Promise<void>((resolveTurn, rejectTurn) => {
      this.turnResolve = resolveTurn
      this.turnReject = rejectTurn
    })

    this.writeJson({
      type: 'user',
      message: {
        role: 'user',
        content: contentBlocks,
      },
    })

    await turnDone
  }

  async cancel(): Promise<void> {
    this.close()
  }

  async setModel(model: string, effort?: string): Promise<void> {
    this.run.model = model
    this.run.effort = effort
  }

  async setAutonomy(autonomy: Autonomy): Promise<void> {
    this.run.autonomy = autonomy
  }

  close(): void {
    this.stopped = true
    const child = this.child
    this.child = null
    if (child) killTree(child)
    if (this.turnResolve) {
      const resolveTurn = this.turnResolve
      this.turnResolve = null
      this.turnReject = null
      resolveTurn()
    }
  }
}
