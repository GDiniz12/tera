import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Terminals } from '../src/main/terminal'
import { schemas } from '../src/shared/validation'
import type { TerminalEvent } from '../src/shared/types'

const directories: string[] = []
const managers: Terminals[] = []

async function scratch() {
  const path = await mkdtemp(join(tmpdir(), 'terabyte-term-test-'))
  directories.push(path)
  return path
}

afterEach(async () => {
  for (const manager of managers.splice(0)) {
    manager.closeAll()
  }
  for (const path of directories.splice(0)) {
    if (!resolve(path).startsWith(join(tmpdir(), 'terabyte-term-test-')))
      throw new Error('Unsafe test cleanup')
    await rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

describe('Terminal embutido (PTY)', () => {
  it('detecta perfis válidos e rejeita perfil desconhecido', async () => {
    const root = await scratch()
    const manager = new Terminals(() => {})
    managers.push(manager)

    const profiles = await manager.profiles()
    expect(profiles.length).toBeGreaterThan(0)
    expect(profiles.filter((item) => item.isDefault)).toHaveLength(1)

    await expect(
      manager.create({
        projectId: 'proj-1',
        cwd: root,
        profileId: 'C:\\Windows\\System32\\calc.exe',
        cols: 80,
        rows: 24,
      }),
    ).rejects.toThrow('Perfil de shell desconhecido.')
  })

  it('executa comandos em PTY real, preserva buffer, isola por projeto e encerra corretamente', async () => {
    const rootA = await scratch()
    const rootB = await scratch()
    const events: TerminalEvent[] = []
    const manager = new Terminals((event) => events.push(event))
    managers.push(manager)

    const profiles = await manager.profiles()
    const cmdOrDefault =
      profiles.find((item) => item.id === 'cmd')?.id ??
      profiles.find((item) => item.isDefault)?.id ??
      profiles[0].id

    const sessionA = await manager.create({
      projectId: 'proj-a',
      cwd: rootA,
      profileId: cmdOrDefault,
      cols: 80,
      rows: 24,
    })
    const sessionB = await manager.create({
      projectId: 'proj-b',
      cwd: rootB,
      profileId: cmdOrDefault,
      cols: 80,
      rows: 24,
    })

    expect(manager.list('proj-a').map((s) => s.id)).toEqual([sessionA.id])
    expect(manager.list('proj-b').map((s) => s.id)).toEqual([sessionB.id])

    manager.resize(sessionA.id, 100, 30)
    const token = 'TERA_TERMINAL_CHECK_42'
    manager.write(sessionA.id, `echo ${token}\r`)

    await new Promise<void>((resolveWait, rejectWait) => {
      const started = Date.now()
      const timer = setInterval(() => {
        if (manager.buffer(sessionA.id).includes(token)) {
          clearInterval(timer)
          resolveWait()
        } else if (Date.now() - started > 8000) {
          clearInterval(timer)
          rejectWait(new Error('Timeout aguardando saída do terminal'))
        }
      }, 50)
    })

    expect(events.some((e) => e.type === 'data' && e.terminalId === sessionA.id)).toBe(true)
    expect(manager.buffer(sessionA.id)).toContain(token)

    manager.clearBuffer(sessionA.id)
    expect(manager.buffer(sessionA.id)).toBe('')

    manager.kill(sessionA.id)
    expect(manager.list('proj-a')).toEqual([])
    expect(() => manager.buffer(sessionA.id)).toThrow('Terminal não encontrado.')

    manager.closeAll()
    expect(manager.list('proj-b')).toEqual([])
  }, 15000)

  it('valida dimensões e payloads de terminal nos schemas IPC', () => {
    expect(() =>
      schemas.terminalCreate.parse({ projectId: 'p1', cols: 5, rows: 24 }),
    ).toThrow()
    expect(() =>
      schemas.terminalResize.parse({ terminalId: 't1', cols: 80, rows: 2 }),
    ).toThrow()
    expect(() =>
      schemas.terminalWrite.parse({ terminalId: 't1', data: 'a'.repeat(70_000) }),
    ).toThrow()
    expect(
      schemas.terminalCreate.parse({ projectId: 'p1', profileId: 'powershell', cols: 100, rows: 24 }),
    ).toEqual({ projectId: 'p1', profileId: 'powershell', cols: 100, rows: 24 })
  })
})
