import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  MAX_ATTACHMENT_BYTES,
  readAttachmentDataUrl,
  resolveAttachmentPath,
  sanitizeAttachmentName,
  saveAttachments,
} from '../src/main/attachments'
import { resolveSubmittedAttachments } from '../src/renderer/src/lib/attachments'
import { Store } from '../src/main/store'
import { Runs } from '../src/main/runs'
import { git } from '../src/main/git'
import { schemas } from '../src/shared/validation'

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const PNG_DATA_URL = `data:image/png;base64,${PNG_1X1_BASE64}`
const TEXT_DATA_URL = `data:text/plain;base64,${Buffer.from('conteudo de teste', 'utf8').toString('base64')}`
const PDF_DATA_URL = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n%fake', 'utf8').toString('base64')}`

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()
    await fn?.()
  }
})

async function createTempDir(prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  cleanups.push(async () => {
    if (!resolve(dir).startsWith(join(tmpdir(), prefix))) throw new Error('Unsafe cleanup')
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  return dir
}

describe('armazenamento seguro de anexos', () => {
  it('salva, sanitiza nomes, lê dataUrl e bloqueia path traversal', async () => {
    const dataDir = await createTempDir('terabyte-att-')
    const saved = await saveAttachments(dataDir, 'run-123', [
      { name: '../../segredo:img?.png', mediaType: 'image/png', dataUrl: PNG_DATA_URL },
      {
        name: '   ',
        mediaType: 'image/jpeg',
        dataUrl: `data:image/jpeg;base64,${PNG_1X1_BASE64}`,
      },
    ])
    expect(saved).toHaveLength(2)
    expect(saved[0].name).toBe('segredo_img_.png')
    expect(saved[1].name).toBe('anexo.jpg')
    expect((await stat(saved[0].absolutePath)).size).toBeGreaterThan(0)

    const roundTrip = await readAttachmentDataUrl(dataDir, 'run-123', saved[0])
    expect(roundTrip).toBe(PNG_DATA_URL)

    expect(() => resolveAttachmentPath(dataDir, '../escape', saved[0])).toThrow()
    expect(() =>
      resolveAttachmentPath(dataDir, 'run-123', { storedName: '../outro.png' }),
    ).toThrow()
    expect(sanitizeAttachmentName('..\\..\\pasta\\foto.webp', 'image/webp')).toBe('foto.webp')
  })

  it('rejeita anexos inválidos, vazios ou acima do limite', async () => {
    const dataDir = await createTempDir('terabyte-att-')
    await expect(
      saveAttachments(dataDir, 'run-1', [
        { name: 'bad.png', mediaType: 'image/png', dataUrl: 'https://example.com/a.png' },
      ]),
    ).rejects.toThrow('Formato de anexo inválido')

    await expect(
      saveAttachments(dataDir, 'run-1', [
        { name: 'vazio.txt', mediaType: 'text/plain', dataUrl: 'data:text/plain;base64,' },
      ]),
    ).rejects.toThrow()

    const oversized = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 65).toString('base64')
    await expect(
      saveAttachments(dataDir, 'run-1', [
        {
          name: 'grande.bin',
          mediaType: 'application/octet-stream',
          dataUrl: `data:application/octet-stream;base64,${oversized}`,
        },
      ]),
    ).rejects.toThrow('excede o limite')
  })
})

describe('validação Zod de anexos', () => {
  it('permite prompt vazio quando há anexos e bloqueia quando ambos estão vazios', () => {
    expect(() =>
      schemas.startRun.parse({
        projectId: 'p1',
        provider: 'codex',
        model: '',
        autonomy: 'approve',
        prompt: '   ',
      }),
    ).toThrow()

    expect(() =>
      schemas.startRun.parse({
        projectId: 'p1',
        provider: 'codex',
        model: '',
        autonomy: 'approve',
        prompt: '',
        attachments: [{ name: 'print.png', mediaType: 'image/png', dataUrl: PNG_DATA_URL }],
      }),
    ).not.toThrow()

    expect(() =>
      schemas.sendMessage.parse({
        runId: 'r1',
        text: '',
        attachments: [{ name: 'nota.txt', mediaType: 'text/plain', dataUrl: TEXT_DATA_URL }],
      }),
    ).not.toThrow()

    expect(() =>
      schemas.sendMessage.parse({
        runId: 'r1',
        text: 'ok',
        attachments: Array.from({ length: 11 }, (_, i) => ({
          name: `a-${i}.png`,
          mediaType: 'image/png',
          dataUrl: PNG_DATA_URL,
        })),
      }),
    ).toThrow()
  })
})

describe('envio de anexos nos provedores e persistência', () => {
  for (const provider of ['codex', 'antigravity'] as const) {
    it(`${provider}: envia imagem sem texto, depois arquivos, persiste no histórico e mantém repo limpo`, async () => {
      const root = await createTempDir('terabyte-att-run-')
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
      cleanups.push(async () => {
        runs.close()
        store.close()
      })

      const run = await runs.start({
        projectId: 'project',
        provider,
        model: '',
        autonomy: 'autonomous',
        prompt: '',
        attachments: [{ name: 'captura.png', mediaType: 'image/png', dataUrl: PNG_DATA_URL }],
      })
      expect(run.title).toBe('Anexo: captura.png')
      await expect.poll(() => runs.details(run.id).run.status).toBe('completed')

      const firstEvents = store.events(run.id)
      const userEvent = firstEvents.find((e) => e.kind === 'user')
      expect(userEvent?.attachments).toHaveLength(1)
      expect(userEvent?.attachments?.[0].name).toBe('captura.png')

      const expectedImageBlock = provider === 'codex' ? 'localImage' : 'image'
      expect(
        firstEvents.some(
          (e) => e.kind === 'assistant' && e.text.includes(`[anexos:${expectedImageBlock}]`),
        ),
      ).toBe(true)

      const readBack = await runs.readAttachment(run.id, userEvent!.attachments![0].id)
      expect(readBack.dataUrl).toBe(PNG_DATA_URL)
      await expect(runs.readAttachment(run.id, 'inexistente')).rejects.toThrow(
        'Anexo não encontrado',
      )

      // Segundo turno com arquivo de texto + PDF
      runs.send(run.id, 'Veja os documentos', [
        { name: 'notas.txt', mediaType: 'text/plain', dataUrl: TEXT_DATA_URL },
        { name: 'especificacao.pdf', mediaType: 'application/pdf', dataUrl: PDF_DATA_URL },
      ])
      await expect.poll(() => store.events(run.id).filter((e) => e.kind === 'user').length).toBe(2)
      await expect.poll(() => runs.details(run.id).run.status).toBe('completed')

      const userEvents = store.events(run.id).filter((e) => e.kind === 'user')
      expect(userEvents).toHaveLength(2)
      expect(userEvents[1].attachments?.map((a) => a.name)).toEqual([
        'notas.txt',
        'especificacao.pdf',
      ])

      if (provider === 'antigravity') {
        const assistantEvents = store.events(run.id).filter((e) => e.kind === 'assistant')
        expect(assistantEvents.at(-1)?.text).toContain('[anexos:resource_link]')
      }

      // Garante que anexos não sujaram o diretório Git do projeto
      const gitStatusOut = await git(repo, ['status', '--porcelain'])
      expect(gitStatusOut.trim()).toBe('')
    })
  }
})

describe('envio de anexos no renderer e CSP', () => {
  it('converte anexos válidos e bloqueia envio quando algum arquivo não virou data URL', () => {
    const resolved = resolveSubmittedAttachments([
      { filename: 'foto.png', mediaType: 'image/png', url: PNG_DATA_URL },
      { url: TEXT_DATA_URL },
    ])
    expect(resolved).toEqual([
      { name: 'foto.png', mediaType: 'image/png', dataUrl: PNG_DATA_URL },
      { name: 'anexo-2', mediaType: 'application/octet-stream', dataUrl: TEXT_DATA_URL },
    ])

    expect(() =>
      resolveSubmittedAttachments([
        { filename: 'foto.png', mediaType: 'image/png', url: 'blob:http://localhost:5173/abc' },
      ]),
    ).toThrow('Não foi possível ler o anexo "foto.png"')

    expect(() =>
      resolveSubmittedAttachments([
        { filename: 'ok.png', mediaType: 'image/png', url: PNG_DATA_URL },
        { filename: 'falhou.jpg', mediaType: 'image/jpeg', url: '' },
      ]),
    ).toThrow('Não foi possível ler o anexo "falhou.jpg"')
  })

  it('permite blob: em img-src e connect-src na CSP do renderer para prévia e leitura de anexos', async () => {
    const html = await readFile(resolve('src/renderer/index.html'), 'utf8')
    const cspMatch = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)
    expect(cspMatch).not.toBeNull()
    const csp = cspMatch![1]
    expect(csp).toMatch(/img-src[^;]*\bblob:/)
    expect(csp).toMatch(/connect-src[^;]*\bblob:/)
  })
})
