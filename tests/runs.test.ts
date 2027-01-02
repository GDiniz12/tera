import { afterEach, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { Store } from '../src/main/store'
import { Runs } from '../src/main/runs'
import { inspectCommand } from '../src/main/providers/process'
import { git } from '../src/main/git'
import type { Run } from '../src/shared/types'
let cleanup: (() => Promise<void>) | undefined
afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'terabyte-runs-'))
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
  })
  const runs = new Runs(store, root, () => {})
  cleanup = async () => {
    runs.close()
    store.close()
    if (!resolve(root).startsWith(join(tmpdir(), 'terabyte-runs-')))
      throw new Error('Unsafe cleanup')
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { root, repo, store, runs }
}
for (const provider of ['codex', 'antigravity'] as const) {
  it(`${provider}: negar permissão, cancelar, retomar e persistir histórico`, async () => {
    const { repo, store, runs } = await setup()
    const run = await runs.start({
      projectId: 'project',
      provider,
      model: '',
      autonomy: 'approve',
      prompt: 'Primeiro turno',
    })
    expect(run.worktree).toBe(repo)
    await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
    const first = runs.details(run.id).approvals[0]
    expect(() => runs.approve(run.id, first.id, 'invalid')).toThrow()
    const denyOption = first.options.find((o) => o.kind === 'deny')
    expect(denyOption).toBeTruthy()
    runs.approve(run.id, first.id, denyOption!.id)
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(store.events(run.id).some((e) => e.text.includes('Negar'))).toBe(true)
    await runs.setModel(run.id, 'test-model', 'high')
    expect(runs.details(run.id).run.effort).toBe('high')
    runs.send(run.id, 'Segundo turno')
    await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
    await runs.cancel(run.id)
    expect(store.get<Run>('runs', run.id).status).toBe('cancelled')
    expect(runs.details(run.id).approvals).toEqual([])
    runs.send(run.id, 'Retomar conversa')
    await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
    const next = runs.details(run.id).approvals[0]
    runs.approve(run.id, next.id, next.options[0].id)
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(store.events(run.id).filter((e) => e.kind === 'user')).toHaveLength(3)
    expect(runs.details(run.id).run.remoteId).toBeTruthy()
  })

  it(`${provider}: acesso completo e lembrar comando sem pedir permissão de novo`, async () => {
    const { store, runs } = await setup()

    // 1. Modo acesso completo não solicita aprovação
    const autoRun = await runs.start({
      projectId: 'project',
      provider,
      model: '',
      autonomy: 'autonomous',
      prompt: 'Executar com acesso completo',
    })
    await expect.poll(() => runs.details(autoRun.id).run.status).toBe('completed')
    expect(runs.details(autoRun.id).approvals).toEqual([])

    // 2. Modo pedir permissão oferece "Sempre permitir" e memoriza o comando
    const run = await runs.start({
      projectId: 'project',
      provider,
      model: '',
      autonomy: 'approve',
      prompt: 'Primeiro comando',
    })
    await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
    const approval = runs.details(run.id).approvals[0]
    const alwaysOption = approval.options.find((o) => o.kind === 'allow_always')
    expect(alwaysOption).toBeTruthy()
    expect(alwaysOption?.rememberCommand).toBe('echo controlled')
    runs.approve(run.id, approval.id, alwaysOption!.id)
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(runs.details(run.id).run.allowedCommands).toEqual(['echo controlled'])

    // 3. Segundo turno com o mesmo comando é aprovado automaticamente
    runs.send(run.id, 'Repetir comando')
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(runs.details(run.id).approvals).toEqual([])
    expect(
      store.events(run.id).some((e) => e.text.includes('Permissão concedida automaticamente')),
    ).toBe(true)

    // 4. Remover comando permitido volta a pedir permissão
    runs.removeAllowedCommand(run.id, 'echo controlled')
    expect(runs.details(run.id).run.allowedCommands).toEqual([])
    runs.send(run.id, 'Comando após remover regra')
    await expect.poll(() => runs.details(run.id).approvals.length).toBe(1)
    const afterRemove = runs.details(run.id).approvals[0]
    runs.approve(run.id, afterRemove.id, afterRemove.options[0].id)
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')

    // 5. Alterar nível de permissão da sessão para acesso completo funciona no próximo turno
    await runs.setAutonomy(run.id, 'autonomous')
    expect(runs.details(run.id).run.autonomy).toBe('autonomous')
    runs.send(run.id, 'Turno após trocar para acesso completo')
    await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
    expect(runs.details(run.id).approvals).toEqual([])
  })
}

it('executa em projeto sem Git e migra execução legada de worktree para o projeto', async () => {
  const { root, repo, store, runs } = await setup()
  const nonGitDir = join(root, 'sem-git')
  await mkdir(nonGitDir)
  store.put('projects', { id: 'plain', name: 'Plain', path: nonGitDir, createdAt: '' })

  const plainRun = await runs.start({
    projectId: 'plain',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Sem Git',
  })
  expect(plainRun.worktree).toBe(nonGitDir)
  expect(plainRun.branch).toBe('')
  expect(plainRun.baseCommit).toBe('')
  await expect.poll(() => runs.details(plainRun.id).approvals.length).toBe(1)
  const approval = runs.details(plainRun.id).approvals[0]
  runs.approve(plainRun.id, approval.id, approval.options[0].id)
  await expect.poll(() => runs.details(plainRun.id).run.status).toBe('completed')

  store.put('runs', {
    id: 'legacy-run',
    projectId: 'project',
    title: 'Legado',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    status: 'interrupted',
    worktree: join(root, 'old-worktree'),
    branch: 'terabyte/legacy-run',
    baseCommit: 'abc',
    remoteId: 'old-remote-id',
    createdAt: '',
  })
  runs.send('legacy-run', 'Continuar no projeto')
  await expect.poll(() => runs.details('legacy-run').approvals.length).toBe(1)
  const legacyApproval = runs.details('legacy-run').approvals[0]
  runs.approve('legacy-run', legacyApproval.id, legacyApproval.options[0].id)
  await expect.poll(() => runs.details('legacy-run').run.status).toBe('completed')
  const updated = runs.details('legacy-run').run
  expect(updated.worktree).toBe(repo)
  expect(updated.remoteId).not.toBe('old-remote-id')
})

it('coleta modelos apenas quando as CLIs estão conectadas', async () => {
  const { runs } = await setup()
  const connected = await runs.providers()
  for (const provider of ['codex', 'antigravity'] as const) {
    const info = connected.find((item) => item.provider === provider)
    expect(info?.available).toBe(true)
    expect(info?.connected).toBe(true)
    expect(info?.models).toEqual(
      provider === 'codex'
        ? [
            {
              id: 'test-model',
              name: 'Controlled model',
              efforts: ['low', 'medium', 'high'],
              defaultEffort: 'medium',
            },
          ]
        : [{ id: 'test-model', name: 'Controlled model' }],
    )
  }

  const previous = process.env.TERA_CLI_UNAUTHENTICATED
  process.env.TERA_CLI_UNAUTHENTICATED = '1'
  try {
    const disconnected = await runs.providers()
    for (const provider of ['codex', 'antigravity'] as const) {
      const info = disconnected.find((item) => item.provider === provider)
      expect(info?.available).toBe(true)
      expect(info?.connected).toBe(false)
      expect(info?.models).toEqual([])
    }
  } finally {
    if (previous === undefined) delete process.env.TERA_CLI_UNAUTHENTICATED
    else process.env.TERA_CLI_UNAUTHENTICATED = previous
  }
})

it('executa múltiplas conversas em paralelo com estados, aprovações e histórico isolados', async () => {
  const { store, runs } = await setup()

  // Inicia conversa 1 e aguarda ficar ativa (esperando aprovação)
  const first = await runs.start({
    projectId: 'project',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Conversa paralela 1',
  })
  await expect.poll(() => runs.details(first.id).approvals.length).toBe(1)
  expect(runs.details(first.id).run.status).toBe('waiting')

  // Enquanto a conversa 1 continua ativa, inicia a conversa 2 no mesmo projeto
  const second = await runs.start({
    projectId: 'project',
    provider: 'antigravity',
    model: '',
    autonomy: 'approve',
    prompt: 'Conversa paralela 2',
  })
  await expect.poll(() => runs.details(second.id).approvals.length).toBe(1)

  // Ambas permanecem ativas ao mesmo tempo com aprovações separadas
  expect(runs.details(first.id).run.status).toBe('waiting')
  expect(runs.details(second.id).run.status).toBe('waiting')
  const firstApproval = runs.details(first.id).approvals[0]
  const secondApproval = runs.details(second.id).approvals[0]
  expect(firstApproval.runId).toBe(first.id)
  expect(secondApproval.runId).toBe(second.id)
  expect(() => runs.approve(first.id, secondApproval.id, secondApproval.options[0].id)).toThrow()

  // Aprovar a conversa 2 conclui apenas a conversa 2; a 1 segue aguardando
  runs.approve(second.id, secondApproval.id, secondApproval.options[0].id)
  await expect.poll(() => runs.details(second.id).run.status).toBe('completed')
  expect(runs.details(first.id).run.status).toBe('waiting')
  expect(runs.details(first.id).approvals).toHaveLength(1)

  // Novo turno na conversa 2 funciona enquanto a conversa 1 ainda está ativa
  runs.send(second.id, 'Segundo turno paralelo na conversa 2')
  await expect.poll(() => runs.details(second.id).approvals.length).toBe(1)
  const secondTurnApproval = runs.details(second.id).approvals[0]

  // Cancelar a conversa 1 não interrompe a conversa 2
  await runs.cancel(first.id)
  expect(runs.details(first.id).run.status).toBe('cancelled')
  expect(runs.details(second.id).run.status).toBe('waiting')
  expect(runs.details(second.id).approvals).toHaveLength(1)

  // Conclui o segundo turno da conversa 2 e verifica isolamento do histórico
  runs.approve(second.id, secondTurnApproval.id, secondTurnApproval.options[0].id)
  await expect.poll(() => runs.details(second.id).run.status).toBe('completed')
  expect(store.events(first.id).filter((e) => e.kind === 'user')).toHaveLength(1)
  expect(store.events(second.id).filter((e) => e.kind === 'user')).toHaveLength(2)
})

it('inspectCommand lê saída --help mesmo quando escrita em stderr', async () => {
  const root = await mkdtemp(join(tmpdir(), 'terabyte-help-'))
  try {
    const script = join(root, 'stderr-help.mjs')
    await writeFile(script, "console.error('Available subcommands:\\n  acp')\n")
    const help = await inspectCommand(
      {
        executable: process.execPath,
        args: [script],
        path: process.execPath,
      },
      ['--help'],
    )
    expect(help).toMatch(/\bacp\b/)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})

it('contabiliza tempo ativo de turno pausando em aprovação e registrando conclusão/cancelamento', async () => {
  const { runs } = await setup()
  const run = await runs.start({
    projectId: 'project',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Turno com pausa para aprovação',
  })

  await expect.poll(() => runs.details(run.id).run.status).toBe('waiting')
  const waitingRun = runs.details(run.id).run
  expect(waitingRun.activeTurn?.startedAt).toBeTruthy()
  expect(waitingRun.activeTurn?.pausedAt).toBeTruthy()

  // Aprova após uma breve espera — o tempo aguardando deve ser descontado em pausedMs
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 80))
  const approval = runs.details(run.id).approvals[0]
  runs.approve(run.id, approval.id, approval.options[0].id)

  await expect.poll(() => runs.details(run.id).run.status).toBe('completed')
  const completedDetails = runs.details(run.id)
  expect(completedDetails.run.activeTurn).toBeUndefined()
  expect(completedDetails.run.turns).toHaveLength(1)
  const firstTurn = completedDetails.run.turns![0]
  expect(firstTurn.status).toBe('completed')
  expect(firstTurn.userEventId).toBeTruthy()
  expect(firstTurn.assistantEventId).toBeTruthy()
  expect(firstTurn.completedAt).toBeTruthy()
  expect(firstTurn.durationMs).toBeGreaterThanOrEqual(0)
  const wallMs = Date.parse(firstTurn.completedAt) - Date.parse(firstTurn.startedAt)
  expect(firstTurn.durationMs).toBeLessThan(wallMs)

  // Segundo turno cancelado também registra duração e horário de encerramento
  runs.send(run.id, 'Segundo turno que será cancelado')
  await expect.poll(() => runs.details(run.id).run.status).toBe('waiting')
  await runs.cancel(run.id)
  const cancelledRun = runs.details(run.id).run
  expect(cancelledRun.activeTurn).toBeUndefined()
  expect(cancelledRun.turns).toHaveLength(2)
  expect(cancelledRun.turns![1]).toMatchObject({
    status: 'cancelled',
  })
  expect(cancelledRun.turns![1].completedAt).toBeTruthy()
  expect(cancelledRun.turns![1].durationMs).toBeGreaterThanOrEqual(0)
})
