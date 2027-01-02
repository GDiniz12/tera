import { afterEach, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Store } from '../src/main/store'
import { Runs } from '../src/main/runs'
import { git } from '../src/main/git'
import { parseOpenCodeModelsOutput } from '../src/main/providers/auth'
import { discoverLocalProvider } from '../src/main/providers/local'
import { schemas } from '../src/shared/validation'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  while (cleanups.length) {
    const fn = cleanups.pop()
    await fn?.()
  }
})

async function setupEnv(overrides?: { localBaseUrl?: string }) {
  const root = await mkdtemp(join(tmpdir(), 'terabyte-new-providers-'))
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
    localBaseUrl: overrides?.localBaseUrl ?? 'http://127.0.0.1:1',
  })
  const runs = new Runs(store, root, () => {})
  cleanups.push(async () => {
    runs.close()
    store.close()
    if (!resolve(root).startsWith(join(tmpdir(), 'terabyte-new-providers-'))) {
      throw new Error('Unsafe cleanup')
    }
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  return { root, repo, store, runs }
}

async function startMockLocalServer(
  handler: (req: { url: string; method: string; body: any }) => {
    status?: number
    headers?: Record<string, string>
    body: string
  },
): Promise<{ url: string; server: Server }> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      let parsed: any
      try {
        parsed = raw ? JSON.parse(raw) : null
      } catch {
        parsed = raw
      }
      const result = handler({ url: req.url ?? '/', method: req.method ?? 'GET', body: parsed })
      res.writeHead(result.status ?? 200, {
        'Content-Type': 'application/json',
        ...result.headers,
      })
      res.end(result.body)
    })
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', () => resolveListen()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Invalid mock server address')
  cleanups.push(
    () => new Promise<void>((resolveClose) => server.close(() => resolveClose())),
  )
  return { url: `http://127.0.0.1:${address.port}`, server }
}

it('opencode: descoberta ACP, aprovação, lembrar comando e parser de modelos', async () => {
  expect(
    parseOpenCodeModelsOutput('anthropic/claude-sonnet-4\nopenai/gpt-5\n# comment\n').map(
      (m) => m.id,
    ),
  ).toEqual(['anthropic/claude-sonnet-4', 'openai/gpt-5'])

  const { runs } = await setupEnv()
  const list = await runs.providers()
  const opencode = list.find((p) => p.provider === 'opencode')
  expect(opencode?.available).toBe(true)
  expect(opencode?.connected).toBe(true)
  expect(opencode?.models).toEqual([{ id: 'test-model', name: 'Controlled model' }])

  const run = await runs.start({
    projectId: 'project',
    provider: 'opencode',
    model: 'test-model',
    autonomy: 'approve',
    prompt: 'Executar via OpenCode',
  })
  await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
  const approval = runs.details(run.id).approvals[0]
  const always = approval.options.find((o) => o.kind === 'allow_always')
  expect(always?.rememberCommand).toBe('echo controlled')
  runs.approve(run.id, approval.id, always!.id)
  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')

  // Segundo turno com o mesmo comando é aprovado automaticamente
  runs.send(run.id, 'Segundo turno OpenCode')
  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
  expect(runs.details(run.id).approvals).toEqual([])
})

it('claude: descoberta, auth, aprovação de comando/edição, troca de modelo e autonomia', async () => {
  const { store, runs } = await setupEnv()
  const list = await runs.providers()
  const claude = list.find((p) => p.provider === 'claude')
  expect(claude?.available).toBe(true)
  expect(claude?.connected).toBe(true)
  expect(claude?.accountLabel).toBe('claude-test@local')
  expect(claude?.models.some((m) => m.id === 'sonnet')).toBe(true)

  // 1. Aprovação de comando e memorização
  const run = await runs.start({
    projectId: 'project',
    provider: 'claude',
    model: 'sonnet',
    effort: 'medium',
    autonomy: 'approve',
    prompt: 'Rodar comando no Claude',
  })
  await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
  const cmdApproval = runs.details(run.id).approvals[0]
  expect(cmdApproval.kind).toBe('command')
  const always = cmdApproval.options.find((o) => o.kind === 'allow_always')
  expect(always?.rememberCommand).toBe('echo controlled-claude')
  runs.approve(run.id, cmdApproval.id, always!.id)
  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
  expect(runs.details(run.id).run.remoteId).toBe('claude-session-1')

  // 2. Aprovação de edição com diff
  runs.send(run.id, 'Por favor editar file.txt')
  await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
  const editApproval = runs.details(run.id).approvals[0]
  expect(editApproval.kind).toBe('edit')
  expect(editApproval.diffs?.[0]?.path).toBe('file.txt')
  runs.approve(run.id, editApproval.id, editApproval.options[0].id)
  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')

  // 3. Trocar modelo/esforço e autonomia para acesso completo
  await runs.setModel(run.id, 'opus', 'high')
  await runs.setAutonomy(run.id, 'autonomous')
  runs.send(run.id, 'Turno autônomo')
  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
  expect(runs.details(run.id).approvals).toEqual([])
  expect(
    store.events(run.id).some((e) => e.kind === 'assistant' && e.text.includes('opus/high')),
  ).toBe(true)

  // 4. Quando desconectado, não expõe modelos
  const prev = process.env.TERA_CLI_UNAUTHENTICATED
  process.env.TERA_CLI_UNAUTHENTICATED = '1'
  try {
    const disconnected = await runs.providers()
    const info = disconnected.find((p) => p.provider === 'claude')
    expect(info?.available).toBe(true)
    expect(info?.connected).toBe(false)
    expect(info?.models).toEqual([])
  } finally {
    if (prev === undefined) delete process.env.TERA_CLI_UNAUTHENTICATED
    else process.env.TERA_CLI_UNAUTHENTICATED = prev
  }
})

it('local: descoberta, agente de código com tools, aprovação, diff e isolamento de arquivos', async () => {
  let step = 0
  let receivedToolOutputs: string[] = []
  const { url } = await startMockLocalServer(({ url: reqUrl, body }) => {
    if (reqUrl === '/v1/models') {
      return {
        body: JSON.stringify({ data: [{ id: 'qwen2.5-coder:7b' }] }),
      }
    }
    if (reqUrl === '/api/version') {
      return { body: JSON.stringify({ version: '0.6.0' }) }
    }
    if (reqUrl === '/v1/chat/completions') {
      step++
      if (step === 1) {
        // Pede para escrever fora do projeto (bloqueado por safePath) e criar arquivo válido no projeto
        const sse = [
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: 'call_escape',
                      type: 'function',
                      function: {
                        name: 'write_file',
                        arguments: JSON.stringify({ path: '../fora.txt', content: 'nao' }),
                      },
                    },
                    {
                      index: 1,
                      id: 'call_edit',
                      type: 'function',
                      function: {
                        name: 'edit_file',
                        arguments: JSON.stringify({
                          path: 'file.txt',
                          old_text: 'base',
                          new_text: 'atualizado-local',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          })}`,
          'data: [DONE]',
        ].join('\n\n')
        return { headers: { 'Content-Type': 'text/event-stream' }, body: `${sse}\n\n` }
      }
      const toolMsgs = (body.messages ?? []).filter((m: any) => m.role === 'tool')
      receivedToolOutputs = toolMsgs.map((m: any) => String(m.content))
      const sse = [
        `data: ${JSON.stringify({
          choices: [{ delta: { content: 'Arquivo atualizado pelo modelo local.' } }],
        })}`,
        'data: [DONE]',
      ].join('\n\n')
      return { headers: { 'Content-Type': 'text/event-stream' }, body: `${sse}\n\n` }
    }
    return { status: 404, body: '{}' }
  })

  const discovery = await discoverLocalProvider(url)
  expect(discovery.available).toBe(true)
  expect(discovery.connected).toBe(true)
  expect(discovery.version).toBe('Ollama 0.6.0')
  expect(discovery.models).toEqual([{ id: 'qwen2.5-coder:7b', name: 'qwen2.5-coder:7b' }])

  const { repo, store, runs } = await setupEnv({ localBaseUrl: url })
  const run = await runs.start({
    projectId: 'project',
    provider: 'local',
    model: 'qwen2.5-coder:7b',
    autonomy: 'approve',
    prompt: 'Atualize file.txt',
  })

  await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
  const approval = runs.details(run.id).approvals[0]
  expect(approval.kind).toBe('edit')
  expect(approval.diffs?.[0]?.path).toBe('file.txt')
  expect(approval.diffs?.[0]?.newText).toBe('atualizado-local')
  runs.approve(run.id, approval.id, approval.options[0].id)

  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
  expect(await readFile(join(repo, 'file.txt'), 'utf8')).toBe('atualizado-local')
  expect(receivedToolOutputs[0]).toContain('Erro de caminho')
  expect(receivedToolOutputs[1]).toContain('Arquivo salvo com sucesso')
  expect(
    store
      .events(run.id)
      .some((e) => e.kind === 'assistant' && e.text.includes('Arquivo atualizado pelo modelo local.')),
  ).toBe(true)
})

it('local: fallback automático para modo chat quando modelo não suporta tools e validação de URL', async () => {
  expect(() =>
    schemas.settings.parse({
      codexPath: '',
      antigravityPath: '',
      opencodePath: '',
      claudePath: '',
      localBaseUrl: 'javascript:alert(1)',
    }),
  ).toThrow()

  let calls = 0
  const { url } = await startMockLocalServer(({ url: reqUrl, body }) => {
    if (reqUrl === '/v1/models') {
      return { body: JSON.stringify({ data: [{ id: 'tiny-chat' }] }) }
    }
    if (reqUrl === '/v1/chat/completions') {
      calls++
      if (body.tools) {
        return {
          status: 400,
          body: JSON.stringify({ error: { message: 'tiny-chat does not support tools' } }),
        }
      }
      return {
        body: JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Resposta em modo chat.' } }],
        }),
      }
    }
    return { status: 404, body: '{}' }
  })

  const { store, runs } = await setupEnv({ localBaseUrl: url })
  const run = await runs.start({
    projectId: 'project',
    provider: 'local',
    model: 'tiny-chat',
    autonomy: 'approve',
    prompt: 'Olá modelo local',
  })
  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
  expect(calls).toBe(2)
  expect(
    store.events(run.id).some((e) => e.kind === 'system' && e.text.includes('modo chat')),
  ).toBe(true)
  expect(
    store.events(run.id).some((e) => e.kind === 'assistant' && e.text.includes('Resposta em modo chat.')),
  ).toBe(true)
})

it('local: distingue runtimes/modelos instalados no disco (parados) e servidor rodando com modelos em memória', async () => {
  const fakeHome = await mkdtemp(join(tmpdir(), 'terabyte-local-home-'))
  cleanups.push(async () => {
    if (!resolve(fakeHome).startsWith(join(tmpdir(), 'terabyte-local-home-'))) {
      throw new Error('Unsafe cleanup')
    }
    await rm(fakeHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  // Cria manifests do Ollama e um GGUF do LM Studio no disco
  const ollamaManifestDir = join(
    fakeHome,
    '.ollama',
    'models',
    'manifests',
    'registry.ollama.ai',
    'library',
    'qwen2.5-coder',
  )
  await mkdir(ollamaManifestDir, { recursive: true })
  await writeFile(join(ollamaManifestDir, '7b'), '{}')

  const lmStudioModelDir = join(fakeHome, '.lmstudio', 'models', 'bartowski', 'llama-3.2')
  await mkdir(lmStudioModelDir, { recursive: true })
  await writeFile(join(lmStudioModelDir, 'Llama-3.2-3B-Instruct-Q4_K_M.gguf'), 'gguf')
  await writeFile(join(lmStudioModelDir, 'mmproj-model-f16.gguf'), 'ignore-mmproj')

  // 1. Nenhum servidor rodando -> status installed-stopped com ambos detectados no disco
  const stopped = await discoverLocalProvider('', {
    homeDir: fakeHome,
    env: {},
    platform: 'linux',
    endpoints: [{ id: 'ollama', url: 'http://127.0.0.1:1', label: 'Ollama' }],
  })
  expect(stopped.available).toBe(false)
  expect(stopped.connected).toBe(false)
  expect(stopped.local.status).toBe('installed-stopped')
  expect(stopped.local.runtimes.map((r) => `${r.id}:${r.status}`)).toEqual([
    'lmstudio:installed',
    'ollama:installed',
  ])
  expect(stopped.local.installedModels).toEqual([
    'Llama-3.2-3B-Instruct-Q4_K_M',
    'qwen2.5-coder:7b',
  ])
  expect(stopped.error).toContain('parado')

  // 2. Servidor Ollama rodando com modelo carregado em memória (/api/ps) + LM Studio parado no disco
  const { url } = await startMockLocalServer(({ url: reqUrl }) => {
    if (reqUrl === '/api/version') return { body: JSON.stringify({ version: '0.7.0' }) }
    if (reqUrl === '/v1/models') {
      return { body: JSON.stringify({ data: [{ id: 'qwen2.5-coder:7b' }] }) }
    }
    if (reqUrl === '/api/ps') {
      return { body: JSON.stringify({ models: [{ name: 'qwen2.5-coder:7b' }] }) }
    }
    return { status: 404, body: '{}' }
  })

  const running = await discoverLocalProvider('', {
    homeDir: fakeHome,
    env: {},
    platform: 'linux',
    endpoints: [{ id: 'ollama', url, label: 'Ollama' }],
  })
  expect(running.available).toBe(true)
  expect(running.connected).toBe(true)
  expect(running.local.status).toBe('running')
  expect(running.local.activeRuntime).toBe('Ollama')
  const ollamaRuntime = running.local.runtimes.find((r) => r.id === 'ollama')
  const lmStudioRuntime = running.local.runtimes.find((r) => r.id === 'lmstudio')
  expect(ollamaRuntime?.status).toBe('running')
  expect(ollamaRuntime?.activeModels).toEqual(['qwen2.5-coder:7b'])
  expect(lmStudioRuntime?.status).toBe('installed')
  expect(lmStudioRuntime?.models).toEqual(['Llama-3.2-3B-Instruct-Q4_K_M'])
})

it('local: lê downloadsFolder do LM Studio e consulta /api/v0/models quando rodando', async () => {
  const fakeHome = await mkdtemp(join(tmpdir(), 'terabyte-lmstudio-home-'))
  const customModels = join(fakeHome, 'custom-lms-models', 'publisher')
  cleanups.push(async () => {
    if (!resolve(fakeHome).startsWith(join(tmpdir(), 'terabyte-lmstudio-home-'))) {
      throw new Error('Unsafe cleanup')
    }
    await rm(fakeHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  await mkdir(join(fakeHome, '.lmstudio'), { recursive: true })
  await mkdir(customModels, { recursive: true })
  await writeFile(
    join(fakeHome, '.lmstudio', 'settings.json'),
    JSON.stringify({ downloadsFolder: join(fakeHome, 'custom-lms-models') }),
  )
  await writeFile(join(customModels, 'DeepSeek-R1-Distill-Q4.gguf'), 'gguf')

  const stopped = await discoverLocalProvider('', {
    homeDir: fakeHome,
    env: {},
    platform: 'linux',
    endpoints: [{ id: 'lmstudio', url: 'http://127.0.0.1:1', label: 'LM Studio' }],
  })
  expect(stopped.local.status).toBe('installed-stopped')
  expect(stopped.local.installedModels).toEqual(['DeepSeek-R1-Distill-Q4'])

  const { url } = await startMockLocalServer(({ url: reqUrl }) => {
    if (reqUrl === '/api/v0/models') {
      return {
        body: JSON.stringify({
          data: [
            { id: 'qwen/qwen2.5-coder-7b', type: 'llm', state: 'loaded' },
            { id: 'meta/llama-3.2-3b', type: 'llm', state: 'not-loaded' },
            { id: 'text-embedding-nomic', type: 'embeddings', state: 'not-loaded' },
          ],
        }),
      }
    }
    return { status: 404, body: '{}' }
  })

  const running = await discoverLocalProvider('', {
    homeDir: fakeHome,
    env: {},
    platform: 'linux',
    endpoints: [{ id: 'lmstudio', url, label: 'LM Studio' }],
  })
  expect(running.available).toBe(true)
  expect(running.connected).toBe(true)
  expect(running.models.map((m) => m.id)).toEqual([
    'qwen/qwen2.5-coder-7b',
    'meta/llama-3.2-3b',
  ])
  const lmRuntime = running.local.runtimes.find((r) => r.id === 'lmstudio')
  expect(lmRuntime?.activeModels).toEqual(['qwen/qwen2.5-coder-7b'])
})
