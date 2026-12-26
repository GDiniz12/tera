import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('../src/main/providers/desktop', () => ({ discoverDesktop: vi.fn() }))
vi.mock('../src/main/providers/install', () => ({ managedCliPath: vi.fn(() => '') }))
vi.mock('node:fs/promises', () => ({ access: vi.fn(), readFile: vi.fn() }))
import { access } from 'node:fs/promises'
import { discoverDesktop } from '../src/main/providers/desktop'
import { managedCliPath } from '../src/main/providers/install'
import { resolveCommand } from '../src/main/providers/process'
import { resolve } from 'node:path'

beforeEach(() => vi.resetAllMocks())

it('usa motor desktop antes de procurar uma CLI gerenciada', async () => {
  const path = resolve('app/resources/codex.exe')
  vi.mocked(discoverDesktop).mockResolvedValue({ status: 'detected', runtimePath: path })
  const command = await resolveCommand('codex', '')
  expect(command).toEqual({ executable: path, path, args: [], source: 'desktop' })
  expect(managedCliPath).not.toHaveBeenCalled()
})

it('preserva a escolha explícita do usuário sem consultar o desktop', async () => {
  const path = resolve('custom/codex.exe')
  expect((await resolveCommand('codex', path)).source).toBe('custom')
  expect(discoverDesktop).not.toHaveBeenCalled()
})

it('mantém a alternativa CLI quando o aplicativo não contém motor', async () => {
  const path = resolve('managed/codex.exe')
  vi.mocked(discoverDesktop).mockResolvedValue({ status: 'detected' })
  vi.mocked(managedCliPath).mockReturnValue(path)
  expect(await resolveCommand('codex', '')).toEqual({
    executable: path,
    path,
    args: [],
    source: 'cli',
  })
})

it('não informa disponibilidade se o motor desapareceu após uma atualização', async () => {
  vi.mocked(discoverDesktop).mockResolvedValue({
    status: 'detected',
    runtimePath: resolve('gone.exe'),
  })
  vi.mocked(access).mockRejectedValue(new Error('ENOENT'))
  await expect(resolveCommand('codex', '')).rejects.toThrow('ENOENT')
})
