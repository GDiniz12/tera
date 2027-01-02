import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Store } from '../src/main/store'
import { Runs } from '../src/main/runs'
import { git } from '../src/main/git'
import { schemas } from '../src/shared/validation'
import {
  formatAcpElicitationContent,
  formatClaudeQuestionAnswers,
  formatCodexUserInputResponse,
  formatQuestionSummaryForLog,
  parseAcpElicitationQuestions,
  parseClaudeQuestions,
  parseCodexUserInputQuestions,
  parseLocalAskUserQuestions,
} from '../src/main/providers/questions'

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

async function setup(localBaseUrl = '') {
  const root = await mkdtemp(join(tmpdir(), 'terabyte-questions-'))
  const repo = join(root, 'repo')
  await mkdir(repo)
  await git(repo, ['init', '-b', 'main'])
  await writeFile(join(repo, 'file.txt'), 'base')
  await git(repo, ['add', '.'])
  await git(repo, [
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@localhost',
    'commit',
    '-m',
    'base',
  ])
  const store = new Store(join(root, 'db.sqlite'))
  store.put('projects', { id: 'project', name: 'Project', path: repo, createdAt: '' })
  store.saveSettings({
    codexPath: resolve('tests/fixtures/cli.mjs'),
    antigravityPath: resolve('tests/fixtures/cli.mjs'),
    opencodePath: resolve('tests/fixtures/cli.mjs'),
    claudePath: resolve('tests/fixtures/claude-cli.mjs'),
    localBaseUrl,
  })
  const runs = new Runs(store, root, () => {})
  cleanup = async () => {
    runs.close()
    store.close()
    if (!resolve(root).startsWith(join(tmpdir(), 'terabyte-questions-')))
      throw new Error('Unsafe cleanup')
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { root, repo, store, runs }
}

describe('protocolo de perguntas ao usuário', () => {
  it('codex: recebe item/tool/requestUserInput, aceita opção e texto livre, e envia resposta', async () => {
    const { store, runs } = await setup()
    const run = await runs.start({
      projectId: 'project',
      provider: 'codex',
      model: '',
      autonomy: 'approve',
      prompt: 'Pode perguntar antes de continuar',
    })

    await expect.poll(() => runs.details(run.id).questions.length).toBe(1)
    expect(runs.details(run.id).run.status).toBe('waiting')
    const q = runs.details(run.id).questions[0]
    expect(q.questions).toHaveLength(1)
    expect(q.questions[0].id).toBe('env')
    expect(q.questions[0].options.map((o) => o.id)).toEqual(['staging', 'prod'])

    // Não permite enviar sem responder pergunta obrigatória
    expect(() =>
      runs.answerQuestion(run.id, q.id, 'submit', {
        env: { selectedOptionIds: [] },
      }),
    ).toThrow('Responda à pergunta')

    // Envia texto livre ("Outro")
    runs.answerQuestion(run.id, q.id, 'submit', {
      env: { selectedOptionIds: [], otherText: 'homologacao' },
    })

    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(runs.details(run.id).questions).toEqual([])
    const assistantText = store
      .events(run.id)
      .filter((e) => e.kind === 'assistant')
      .map((e) => e.text)
      .join('\n')
    expect(assistantText).toContain('"env":{"answers":["homologacao"]}')
    expect(store.events(run.id).some((e) => e.text.includes('Ambiente: homologacao'))).toBe(true)
  })

  it('acp (antigravity): recebe elicitation/create e converte tipos boolean/enum na resposta', async () => {
    const { store, runs } = await setup()
    const run = await runs.start({
      projectId: 'project',
      provider: 'antigravity',
      model: '',
      autonomy: 'approve',
      prompt: 'Pode perguntar as opções de build',
    })

    await expect.poll(() => runs.details(run.id).questions.length).toBe(1)
    const q = runs.details(run.id).questions[0]
    expect(q.description).toBe('Confirme as preferências do build')
    expect(q.questions.map((item) => item.id)).toEqual(['target', 'minify'])

    runs.answerQuestion(run.id, q.id, 'submit', {
      target: { selectedOptionIds: ['desktop'] },
      minify: { selectedOptionIds: ['true'] },
    })

    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    const assistantText = store
      .events(run.id)
      .filter((e) => e.kind === 'assistant')
      .map((e) => e.text)
      .join('\n')
    expect(assistantText).toContain('"action":"accept"')
    expect(assistantText).toContain('"target":"desktop"')
    expect(assistantText).toContain('"minify":true')
  })

  it('claude: exibe AskUserQuestion mesmo em modo autônomo e suporta envio e cancelamento', async () => {
    const { store, runs } = await setup()
    const run = await runs.start({
      projectId: 'project',
      provider: 'claude',
      model: 'sonnet',
      autonomy: 'autonomous',
      prompt: 'Pode perguntar o banco de dados',
    })

    await expect.poll(() => runs.details(run.id).questions.length).toBe(1)
    expect(runs.details(run.id).run.status).toBe('waiting')
    const q = runs.details(run.id).questions[0]
    const item = q.questions[0]
    expect(item.question).toBe('Qual banco de dados prefere?')

    runs.answerQuestion(run.id, q.id, 'submit', {
      [item.id]: { selectedOptionIds: ['SQLite'] },
    })

    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    const assistantText = store
      .events(run.id)
      .filter((e) => e.kind === 'assistant')
      .map((e) => e.text)
      .join('\n')
    expect(assistantText).toContain('"Qual banco de dados prefere?":"SQLite"')

    // Segundo turno cancelando/pulando a pergunta
    runs.send(run.id, 'Pode perguntar de novo')
    await expect.poll(() => runs.details(run.id).questions.length).toBe(1)
    const secondQ = runs.details(run.id).questions[0]
    runs.answerQuestion(run.id, secondQ.id, 'cancel')
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    const allAssistant = store
      .events(run.id)
      .filter((e) => e.kind === 'assistant')
      .map((e) => e.text)
      .join('\n')
    expect(allAssistant).toContain('[pergunta-cancelada]')
  })

  it('local: ferramenta ask_user pausa o turno, coleta resposta do usuário e devolve ao modelo', async () => {
    let callCount = 0
    let receivedToolResult = ''
    const server = createServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: [{ id: 'local-test-model' }] }))
        return
      }
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        let body = ''
        req.on('data', (chunk) => {
          body += chunk
        })
        req.on('end', () => {
          callCount += 1
          const parsed = JSON.parse(body)
          if (callCount === 1) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      role: 'assistant',
                      content: '',
                      tool_calls: [
                        {
                          id: 'call_ask_1',
                          type: 'function',
                          function: {
                            name: 'ask_user',
                            arguments: JSON.stringify({
                              questions: [
                                {
                                  header: 'Tema',
                                  question: 'Quais estilos deseja incluir?',
                                  multiSelect: true,
                                  options: [
                                    { label: 'Escuro', description: 'Tema escuro padrão' },
                                    { label: 'Compacto', description: 'Espaçamento reduzido' },
                                  ],
                                },
                              ],
                            }),
                          },
                        },
                      ],
                    },
                  },
                ],
              }),
            )
            return
          }
          const toolMsg = parsed.messages.find((m: any) => m.role === 'tool')
          receivedToolResult = String(toolMsg?.content ?? '')
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: `Aplicado conforme sua resposta: ${receivedToolResult}`,
                  },
                },
              ],
            }),
          )
        })
        return
      }
      res.writeHead(404)
      res.end()
    })

    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const { runs } = await setup(`http://127.0.0.1:${port}`)
    const prevCleanup = cleanup
    cleanup = async () => {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
      await prevCleanup?.()
    }

    const run = await runs.start({
      projectId: 'project',
      provider: 'local',
      model: 'local-test-model',
      autonomy: 'approve',
      prompt: 'Configure o tema',
    })

    await expect.poll(() => runs.details(run.id).questions.length).toBe(1)
    const q = runs.details(run.id).questions[0]
    const item = q.questions[0]
    expect(item.multiSelect).toBe(true)

    runs.answerQuestion(run.id, q.id, 'submit', {
      [item.id]: { selectedOptionIds: ['Escuro', 'Compacto'], otherText: 'Fonte grande' },
    })

    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(receivedToolResult).toContain('Escuro, Compacto, Fonte grande')
  })

  it('mascara campos secretos no log e valida schema IPC de answerQuestion', () => {
    const codexQuestions = parseCodexUserInputQuestions({
      questions: [{ id: 'token', header: 'Chave', question: 'Informe a chave', isSecret: true }],
    })
    const log = formatQuestionSummaryForLog(codexQuestions, {
      token: { selectedOptionIds: [], otherText: 'segredo-super-confidencial' },
    })
    expect(log).not.toContain('segredo-super-confidencial')
    expect(log).toContain('••••••')

    const claudeQs = parseClaudeQuestions({
      questions: [{ question: 'Framework?', options: [{ label: 'React' }, { label: 'Vue' }] }],
    })
    expect(
      formatClaudeQuestionAnswers(claudeQs, {
        [claudeQs[0].id]: { selectedOptionIds: ['React'] },
      }),
    ).toEqual({ 'Framework?': 'React' })

    expect(
      formatCodexUserInputResponse(codexQuestions, {
        token: { selectedOptionIds: [], otherText: 'abc' },
      }),
    ).toEqual({ answers: { token: { answers: ['abc'] } } })

    const parsedAcp = parseAcpElicitationQuestions({
      mode: 'form',
      requestedSchema: {
        type: 'object',
        properties: { retries: { type: 'integer', title: 'Tentativas' } },
        required: ['retries'],
      },
    })
    expect(parsedAcp).not.toBeNull()
    expect(
      formatAcpElicitationContent(parsedAcp!.questions, parsedAcp!.fieldTypes, {
        retries: { selectedOptionIds: [], otherText: '3' },
      }),
    ).toEqual({ retries: 3 })

    expect(parseLocalAskUserQuestions({ question: 'Pergunta simples?' })).toHaveLength(1)

    expect(
      schemas.answerQuestion.safeParse({
        runId: 'run-1',
        questionId: 'q-1',
        action: 'submit',
        answers: { q_0: { selectedOptionIds: ['opt1'], otherText: 'extra' } },
      }).success,
    ).toBe(true)
    expect(
      schemas.answerQuestion.safeParse({
        runId: 'run-1',
        questionId: 'q-1',
        action: 'invalid',
      }).success,
    ).toBe(false)
  })

  it('acp: funde campo Other separado em allowOther na própria pergunta e mapeia resposta de volta', () => {
    const parsed = parseAcpElicitationQuestions({
      mode: 'form',
      requestedSchema: {
        type: 'object',
        properties: {
          q0: {
            type: 'string',
            title: 'Framework',
            description: 'Qual framework prefere?',
            enum: ['React', 'Vue'],
          },
          q0_other: {
            type: 'string',
            title: 'Other',
            description: 'Qual framework prefere?',
          },
          q1: {
            type: 'array',
            title: 'Recursos',
            description: 'Quais recursos incluir?',
            items: { type: 'string', enum: ['Auth', 'Logs'] },
          },
          q1_custom: {
            type: 'string',
            title: 'Quais recursos incluir? (Other)',
          },
          confirm: {
            type: 'boolean',
            title: 'Confirmar',
          },
          notes: {
            type: 'string',
            title: 'Observações',
          },
        },
        required: ['q0', 'confirm'],
      },
    })

    expect(parsed).not.toBeNull()
    expect(parsed!.questions.map((q) => q.id)).toEqual(['q0', 'q1', 'confirm', 'notes'])
    expect(parsed!.questions[0].allowOther).toBe(true)
    expect(parsed!.questions[1].multiSelect).toBe(true)
    expect(parsed!.questions[1].allowOther).toBe(true)
    expect(parsed!.questions[2].allowOther).toBe(false)
    expect(parsed!.otherKeys).toEqual({ q0: 'q0_other', q1: 'q1_custom' })

    // Escolhendo opção sugerida em q0 e opção + Outro em q1
    expect(
      formatAcpElicitationContent(
        parsed!.questions,
        parsed!.fieldTypes,
        {
          q0: { selectedOptionIds: ['React'] },
          q1: { selectedOptionIds: ['Auth'], otherText: 'Métricas' },
          confirm: { selectedOptionIds: ['true'] },
          notes: { selectedOptionIds: [], otherText: 'Sem pressa' },
        },
        parsed!.otherKeys,
      ),
    ).toEqual({
      q0: 'React',
      q1: ['Auth'],
      q1_custom: 'Métricas',
      confirm: true,
      notes: 'Sem pressa',
    })

    // Escolhendo "Outro" em q0 envia o texto na chave q0_other
    expect(
      formatAcpElicitationContent(
        parsed!.questions,
        parsed!.fieldTypes,
        {
          q0: { selectedOptionIds: [], otherText: 'Svelte' },
          confirm: { selectedOptionIds: ['false'] },
        },
        parsed!.otherKeys,
      ),
    ).toEqual({
      q0_other: 'Svelte',
      confirm: false,
    })
  })
})
