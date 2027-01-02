import { afterEach, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { Store } from '../src/main/store'
import { MAX_QUEUED_PROMPTS, Runs } from '../src/main/runs'
import { git } from '../src/main/git'
import { schemas } from '../src/shared/validation'
import type { AttachmentInput, Run } from '../src/shared/types'

let cleanup: (() => Promise<void>) | undefined

afterEach(async () => {
  await cleanup?.()
  cleanup = undefined
})

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'terabyte-queue-'))
  const repo = join(root, 'repo')
  const dbPath = join(root, 'db.sqlite')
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
  const store = new Store(dbPath)
  store.put('projects', { id: 'project', name: 'Project', path: repo, createdAt: '' })
  store.saveSettings({
    codexPath: resolve('tests/fixtures/cli.mjs'),
    antigravityPath: resolve('tests/fixtures/cli.mjs'),
  })
  const runs = new Runs(store, root, () => {})
  cleanup = async () => {
    runs.close()
    store.close()
    if (!resolve(root).startsWith(join(tmpdir(), 'terabyte-queue-')))
      throw new Error('Unsafe cleanup')
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  return { root, repo, dbPath, store, runs }
}

it('enfileira prompts durante waiting/running e despacha automaticamente em ordem FIFO', async () => {
  const { store, runs } = await setup()
  const run = await runs.start({
    projectId: 'project',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Turno 1',
  })

  // Aguarda entrar em waiting (aprovação pendente)
  await expect.poll(() => runs.details(run.id).run.status).toBe('waiting')

  // Enfileira 2 prompts enquanto está em waiting
  const q1 = await runs.enqueue(run.id, 'Turno 2 da fila')
  const q2 = await runs.enqueue(run.id, 'Turno 3 da fila')
  expect(runs.details(run.id).run.queuedPrompts?.map((item) => item.id)).toEqual([q1.id, q2.id])

  // Aprova o Turno 1 com "Sempre permitir" para que os próximos rodem automaticamente
  const firstApproval = runs.details(run.id).approvals[0]
  const alwaysOption = firstApproval.options.find((o) => o.kind === 'allow_always')
  expect(alwaysOption).toBeTruthy()
  runs.approve(run.id, firstApproval.id, alwaysOption!.id)

  // Aguarda todos os 3 turnos concluírem e a fila esvaziar
  await expect
    .poll(() => {
      const details = runs.details(run.id)
      const userEvents = details.events.filter((e) => e.kind === 'user')
      return {
        status: details.run.status,
        queued: details.run.queuedPrompts?.length ?? 0,
        userCount: userEvents.length,
      }
    })
    .toEqual({ status: 'completed', queued: 0, userCount: 3 })

  const userTexts = store
    .events(run.id)
    .filter((e) => e.kind === 'user')
    .map((e) => e.text)
  expect(userTexts).toEqual(['Turno 1', 'Turno 2 da fila', 'Turno 3 da fila'])
})

it('pausa automaticamente a fila ao cancelar turno, permite editar/reordenar/remover e retomar com novo modo', async () => {
  const { store, runs } = await setup()
  const run = await runs.start({
    projectId: 'project',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Turno inicial',
  })

  await expect.poll(() => runs.details(run.id).run.status).toBe('waiting')

  const first = await runs.enqueue(run.id, 'Prompt A')
  const second = await runs.enqueue(run.id, 'Prompt B')
  const third = await runs.enqueue(run.id, 'Prompt C')

  // Reordena: move B para cima -> [B, A, C]
  runs.reorderQueuedPrompt(run.id, second.id, 'up')
  expect(runs.details(run.id).run.queuedPrompts?.map((item) => item.text)).toEqual([
    'Prompt B',
    'Prompt A',
    'Prompt C',
  ])

  // Edita B inline mantendo posição
  await runs.updateQueuedPrompt(run.id, second.id, 'Prompt B editado')
  expect(runs.details(run.id).run.queuedPrompts?.map((item) => item.text)).toEqual([
    'Prompt B editado',
    'Prompt A',
    'Prompt C',
  ])

  // Remove C
  await runs.removeQueuedPrompt(run.id, third.id)
  expect(runs.details(run.id).run.queuedPrompts?.map((item) => item.id)).toEqual([
    second.id,
    first.id,
  ])

  // Cancela o turno atual -> fila deve pausar preservando os 2 itens
  await runs.cancel(run.id)
  const afterCancel = runs.details(run.id).run
  expect(afterCancel.status).toBe('cancelled')
  expect(afterCancel.queuePaused).toBe(true)
  expect(afterCancel.queuedPrompts?.map((item) => item.text)).toEqual([
    'Prompt B editado',
    'Prompt A',
  ])

  // Com a fila pausada, enfileirar novo item adiciona ao final sem disparar automaticamente
  await runs.enqueue(run.id, 'Prompt D')
  expect(runs.details(run.id).run.status).toBe('cancelled')
  expect(runs.details(run.id).run.queuedPrompts?.map((item) => item.text)).toEqual([
    'Prompt B editado',
    'Prompt A',
    'Prompt D',
  ])

  // Troca autonomia para acesso completo enquanto pausado e retoma a fila
  await runs.setAutonomy(run.id, 'autonomous')
  runs.setQueuePaused(run.id, false)

  await expect
    .poll(() => {
      const details = runs.details(run.id)
      const userEvents = details.events.filter((e) => e.kind === 'user')
      return {
        status: details.run.status,
        queued: details.run.queuedPrompts?.length ?? 0,
        userCount: userEvents.length,
      }
    })
    .toEqual({ status: 'completed', queued: 0, userCount: 4 })

  const userTexts = store
    .events(run.id)
    .filter((e) => e.kind === 'user')
    .map((e) => e.text)
  expect(userTexts).toEqual(['Turno inicial', 'Prompt B editado', 'Prompt A', 'Prompt D'])
})

it('suporta anexos na fila, limpa arquivos removidos e persiste fila pausada ao reabrir o banco', async () => {
  const { root, dbPath, runs } = await setup()
  const run = await runs.start({
    projectId: 'project',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Turno base',
  })

  await expect.poll(() => runs.details(run.id).run.status).toBe('waiting')

  const attachment: AttachmentInput = {
    name: 'pixel.png',
    mediaType: 'image/png',
    dataUrl: TINY_PNG_DATA_URL,
  }
  const queuedWithFile = await runs.enqueue(run.id, 'Analise a imagem', [attachment])
  expect(queuedWithFile.attachments).toHaveLength(1)

  const attachmentId = queuedWithFile.attachments![0].id
  const storedPath = runs.attachmentPath(run.id, attachmentId)
  await expect(access(storedPath)).resolves.toBeUndefined()

  // Leitura do anexo enquanto ainda está na fila
  const loaded = await runs.readAttachment(run.id, attachmentId)
  expect(loaded.name).toBe('pixel.png')

  // Outro item com anexo que será removido via clearQueue / removeQueuedPrompt
  const removable = await runs.enqueue(run.id, 'Removível', [attachment])
  const removablePath = runs.attachmentPath(run.id, removable.attachments![0].id)
  await runs.removeQueuedPrompt(run.id, removable.id)
  await expect(access(removablePath)).rejects.toThrow()

  // Simula fechar e reabrir o aplicativo (Store novo no mesmo SQLite)
  runs.close()
  const reopenedStore = new Store(dbPath)
  try {
    const restoredRun = reopenedStore.get<Run>('runs', run.id)
    expect(restoredRun.status).toBe('interrupted')
    expect(restoredRun.queuePaused).toBe(true)
    expect(restoredRun.queuedPrompts).toHaveLength(1)
    expect(restoredRun.queuedPrompts![0].text).toBe('Analise a imagem')
    expect(restoredRun.queuedPrompts![0].attachments).toHaveLength(1)

    // Limpar fila remove o arquivo de anexo restante
    const reopenedRuns = new Runs(reopenedStore, root, () => {})
    try {
      await reopenedRuns.clearQueue(run.id)
      expect(reopenedRuns.details(run.id).run.queuedPrompts).toBeUndefined()
      expect(reopenedRuns.details(run.id).run.queuePaused).toBeUndefined()
      await expect(access(storedPath)).rejects.toThrow()
    } finally {
      reopenedRuns.close()
    }
  } finally {
    reopenedStore.close()
  }
})

it('respeita limite de 50 prompts na fila e valida payloads IPC via Zod', async () => {
  const { runs } = await setup()
  const run = await runs.start({
    projectId: 'project',
    provider: 'codex',
    model: '',
    autonomy: 'approve',
    prompt: 'Turno base',
  })
  await expect.poll(() => runs.details(run.id).run.status).toBe('waiting')

  for (let i = 0; i < MAX_QUEUED_PROMPTS; i++) {
    await runs.enqueue(run.id, `Item ${i + 1}`)
  }
  await expect(runs.enqueue(run.id, 'Excedente')).rejects.toThrow(/limite de 50/)

  expect(() => schemas.enqueuePrompt.parse({ runId: 'r1', text: '   ' })).toThrow()
  expect(() =>
    schemas.enqueuePrompt.parse({
      runId: 'r1',
      text: 'ok',
    }),
  ).not.toThrow()
  expect(() =>
    schemas.reorderQueuedPrompt.parse({
      runId: 'r1',
      promptId: 'p1',
      direction: 'sideways',
    }),
  ).toThrow()
  expect(() =>
    schemas.setQueuePaused.parse({
      runId: 'r1',
      paused: true,
    }),
  ).not.toThrow()
})
