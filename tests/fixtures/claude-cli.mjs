import { createInterface } from 'node:readline'
import process from 'node:process'
import console from 'node:console'

const unauthenticated = process.env.TERA_CLI_UNAUTHENTICATED === '1'

if (process.argv.includes('--version')) {
  console.log('2.1.179 (Claude Code)')
  process.exit(0)
}
if (process.argv.includes('--help')) {
  console.log('Usage: claude [options]\n  -p, --print\n  --output-format <format> (stream-json)\n  --input-format <format> (stream-json)')
  process.exit(0)
}
if (process.argv.includes('auth') && process.argv.includes('status')) {
  if (unauthenticated) {
    console.log(JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' }))
    process.exit(1)
  }
  console.log(
    JSON.stringify({
      loggedIn: true,
      authMethod: 'claude.ai',
      email: 'claude-test@local',
      apiProvider: 'firstParty',
    }),
  )
  process.exit(0)
}

const permissionModeIdx = process.argv.indexOf('--permission-mode')
const permissionMode = permissionModeIdx >= 0 ? process.argv[permissionModeIdx + 1] : 'default'
const modelIdx = process.argv.indexOf('--model')
const model = modelIdx >= 0 ? process.argv[modelIdx + 1] : 'sonnet'
const effortIdx = process.argv.indexOf('--effort')
const effort = effortIdx >= 0 ? process.argv[effortIdx + 1] : ''
const resumeIdx = process.argv.indexOf('--resume')
const sessionId = resumeIdx >= 0 && process.argv[resumeIdx + 1] ? process.argv[resumeIdx + 1] : 'claude-session-1'

const emit = (payload) => process.stdout.write(JSON.stringify(payload) + '\n')

emit({ type: 'system', subtype: 'init', session_id: sessionId, model })

let pendingTurn = null

function finishTurn(note = '') {
  const text = `Resposta Claude (${model}${effort ? `/${effort}` : ''})${note ? ` ${note}` : ''}.`
  emit({
    type: 'stream_event',
    session_id: sessionId,
    event: {
      type: 'content_block_delta',
      delta: { type: 'text_delta', text },
    },
  })
  emit({
    type: 'assistant',
    session_id: sessionId,
    message: {
      role: 'assistant',
      content: [{ type: 'text', text }],
    },
  })
  emit({
    type: 'result',
    subtype: 'success',
    is_error: false,
    session_id: sessionId,
    result: text,
  })
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let message
  try {
    message = JSON.parse(trimmed)
  } catch {
    return
  }

  if (message.type === 'user') {
    const textBlock = Array.isArray(message.message?.content)
      ? message.message.content.find((b) => b?.type === 'text')?.text ?? ''
      : String(message.message?.content ?? '')

    if (textBlock.includes('perguntar')) {
      pendingTurn = { text: textBlock, isQuestion: true }
      emit({
        type: 'control_request',
        request_id: 'req-question-1',
        request: {
          subtype: 'can_use_tool',
          tool_name: 'AskUserQuestion',
          input: {
            questions: [
              {
                header: 'Banco',
                question: 'Qual banco de dados prefere?',
                multiSelect: false,
                options: [
                  { label: 'SQLite', description: 'Local sem servidor' },
                  { label: 'PostgreSQL', description: 'Servidor dedicado' },
                ],
              },
            ],
          },
        },
      })
      return
    }

    if (permissionMode === 'bypassPermissions') {
      finishTurn('[auto]')
      return
    }

    pendingTurn = { text: textBlock }
    if (textBlock.includes('editar')) {
      emit({
        type: 'control_request',
        request_id: 'req-edit-1',
        request: {
          subtype: 'can_use_tool',
          tool_name: 'Edit',
          input: {
            file_path: 'file.txt',
            old_string: 'base',
            new_string: 'editado',
          },
        },
      })
    } else {
      emit({
        type: 'control_request',
        request_id: 'req-bash-1',
        request: {
          subtype: 'can_use_tool',
          tool_name: 'Bash',
          input: {
            command: 'echo controlled-claude',
            description: 'Comando controlado',
          },
        },
      })
    }
    return
  }

  if (message.type === 'control_response' && pendingTurn) {
    const resp = message.response?.response ?? {}
    const wasQuestion = pendingTurn.isQuestion
    pendingTurn = null
    if (wasQuestion) {
      finishTurn(
        resp.behavior === 'allow'
          ? `[resposta:${JSON.stringify(resp.updatedInput?.answers ?? {})}]`
          : '[pergunta-cancelada]',
      )
      return
    }
    finishTurn(resp.behavior === 'allow' ? '[permitido]' : '[negado]')
  }
})
