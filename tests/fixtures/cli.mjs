import { createInterface } from 'node:readline'
import process from 'node:process'
import console from 'node:console'
if (process.argv.includes('usage')) {
  console.log(
    JSON.stringify({
      command: {
        data: {
          groups: [
            {
              name: 'Controlled Gemini',
              buckets: [
                {
                  id: '5h',
                  window: '5h',
                  remaining_fraction: 0.75,
                  reset_time: '2030-01-01T00:00:00Z',
                },
                { id: 'weekly', window: 'weekly', remaining_fraction: 0.25 },
              ],
            },
          ],
        },
      },
    }),
  )
  process.exit(0)
}
if (process.argv.includes('--version')) {
  console.log('controlled-cli 1.0.0')
  process.exit(0)
}
if (process.argv.includes('--help')) {
  console.log('app-server acp')
  process.exit(0)
}
const codex = !process.argv.includes('acp')
const unauthenticated = process.env.TERA_CLI_UNAUTHENTICATED === '1'
const send = (value) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n')
let pending
let codexApprovalPolicy = 'on-request'
let acpMode = 'default'
function completeTurn(request) {
  const responseText = request.params?.effort
    ? `Resposta controlada (${request.params.effort}).`
    : 'Resposta controlada.'
  if (codex) {
    send({
      method: 'item/agentMessage/delta',
      params: { itemId: 'answer', delta: responseText },
    })
    send({
      method: 'item/completed',
      params: { item: { type: 'agentMessage', id: 'answer', text: responseText } },
    })
    send({ method: 'turn/completed', params: { turn: { status: 'completed' } } })
  } else {
    send({
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Resposta controlada.' },
        },
      },
    })
    send({ id: request.id, result: { stopReason: 'end_turn' } })
  }
}
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line)
  const reply = (result) => send({ id: m.id, result })
  if (m.method === 'initialize')
    return reply(
      codex
        ? { userAgent: 'test' }
        : { protocolVersion: 1, agentCapabilities: { loadSession: true } },
    )
  if (m.method === 'initialized') return
  if (m.method === 'account/rateLimits/read')
    return reply({
      rateLimits: {
        primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1893456000 },
        secondary: { usedPercent: 75, windowDurationMins: 10080 },
      },
    })
  if (m.method === 'account/read')
    return reply(
      unauthenticated
        ? { account: null, requiresOpenaiAuth: true }
        : { account: { email: 'test@local', type: 'chatgpt' } },
    )
  if (m.method === 'model/list')
    return reply({
      data: [
        {
          id: 'test-model',
          displayName: 'Controlled model',
          defaultReasoningEffort: 'medium',
          supportedReasoningEfforts: [
            { reasoningEffort: 'low' },
            { reasoningEffort: 'medium' },
            { reasoningEffort: 'high' },
          ],
        },
      ],
    })
  if (['thread/start', 'thread/resume'].includes(m.method)) {
    codexApprovalPolicy = m.params?.approvalPolicy ?? 'on-request'
    return reply({ thread: { id: 'thread-test' } })
  }
  if (['session/new', 'session/load'].includes(m.method)) {
    if (m.method === 'session/new' && unauthenticated)
      return send({ id: m.id, error: { code: -32000, message: 'Authentication required' } })
    return reply({
      sessionId: 'session-test',
      modes: { availableModes: [{ id: 'default' }, { id: 'auto' }] },
      models: { availableModels: [{ modelId: 'test-model', name: 'Controlled model' }] },
    })
  }
  if (m.method === 'session/set_mode') {
    acpMode = m.params?.modeId ?? 'default'
    return reply({})
  }
  if (m.method === 'session/set_model') return reply({})
  if (m.method === 'turn/start') {
    reply({ turn: { id: 'turn-test' } })
    send({ method: 'turn/started', params: { turn: { id: 'turn-test' } } })
    if (codexApprovalPolicy === 'never') {
      completeTurn(m)
      return
    }
    send({
      id: 700,
      method: 'item/commandExecution/requestApproval',
      params: { command: 'echo controlled', cwd: process.cwd(), reason: 'Teste controlado' },
    })
    pending = m
    return
  }
  if (m.method === 'session/prompt') {
    if (acpMode === 'auto') {
      completeTurn(m)
      return
    }
    send({
      id: 700,
      method: 'session/request_permission',
      params: {
        toolCall: {
          title: 'Executar echo controlled',
          kind: 'execute',
          rawInput: { CommandLine: 'echo controlled' },
        },
        options: [
          { optionId: 'allow', name: 'Permitir', kind: 'allow_once' },
          { optionId: 'deny', name: 'Negar', kind: 'reject_once' },
        ],
      },
    })
    pending = m
    return
  }
  if (m.id === 700 && m.result && pending) {
    completeTurn(pending)
    pending = undefined
    return
  }
  if (m.method === 'turn/interrupt') return reply({})
  if (m.method === 'session/cancel') return
  if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'Unknown method' } })
})
