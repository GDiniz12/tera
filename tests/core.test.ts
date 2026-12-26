import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile as read, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Store } from '../src/main/store'
import { readFile, safePath, saveFile, searchFiles } from '../src/main/files'
import { git, gitHeadInfo, gitStatus, projectDiff } from '../src/main/git'
import { schemas } from '../src/shared/validation'
import type { Run, Task } from '../src/shared/types'
const directories: string[] = []
async function scratch() {
  const path = await mkdtemp(join(tmpdir(), 'terabyte-test-'))
  directories.push(path)
  return path
}
afterEach(async () => {
  for (const path of directories.splice(0)) {
    if (!resolve(path).startsWith(join(tmpdir(), 'terabyte-test-')))
      throw new Error('Unsafe test cleanup')
    await rm(path, { recursive: true, force: true })
  }
})
describe('Arquivos', () => {
  it('impede traversal, .git, caminhos absolutos e links externos', async () => {
    const root = await scratch(),
      outside = await scratch()
    await mkdir(join(root, 'src'))
    await writeFile(join(root, 'src/a.txt'), 'safe')
    await expect(safePath(root, '../outside')).rejects.toThrow()
    await expect(safePath(root, '.git/config', true)).rejects.toThrow()
    await expect(safePath(root, '.git./config', true)).rejects.toThrow()
    await expect(safePath(root, outside)).rejects.toThrow()
    await symlink(
      outside,
      join(root, 'external'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    await expect(safePath(root, 'external/new.txt', true)).rejects.toThrow()
    expect(await safePath(root, 'src/a.txt')).toBe(join(root, 'src/a.txt'))
  })
  it('recusa sobrescrever mudança externa e permite salvar após reler', async () => {
    const root = await scratch()
    await writeFile(join(root, 'a.txt'), 'original')
    const before = await readFile(root, 'a.txt')
    await writeFile(join(root, 'a.txt'), 'externo')
    await expect(saveFile(root, 'a.txt', 'meu texto', before.revision)).rejects.toThrow('CONFLICT')
    expect(await read(join(root, 'a.txt'), 'utf8')).toBe('externo')
    const current = await readFile(root, 'a.txt')
    await saveFile(root, 'a.txt', 'mesclado', current.revision)
    expect((await readFile(root, 'a.txt')).text).toBe('mesclado')
  })
  it('classifica binários e pesquisa ignorando dependências', async () => {
    const root = await scratch()
    await mkdir(join(root, 'node_modules'))
    await writeFile(join(root, 'image.bin'), Buffer.from([1, 0, 255]))
    await writeFile(join(root, 'task.ts'), 'hello')
    await writeFile(join(root, 'node_modules/task.ts'), 'skip')
    expect((await readFile(root, 'image.bin')).binary).toBe(true)
    expect((await searchFiles(root, 'task')).map((f) => f.path)).toEqual(['task.ts'])
  })
})
describe('Persistência e validação', () => {
  it('preserva tarefas e eventos; recupera execução ativa como interrompida', async () => {
    const root = await scratch(),
      filename = join(root, 'data.sqlite')
    let store = new Store(filename)
    const task: Task = {
      id: 't',
      projectId: 'p',
      title: 'Criar app',
      description: 'Contexto',
      dueDate: '2027-01-01',
      status: 'review',
      createdAt: new Date().toISOString(),
    }
    store.put('tasks', task)
    store.put('runs', {
      id: 'r',
      projectId: 'p',
      title: 'run',
      provider: 'codex',
      model: '',
      autonomy: 'approve',
      status: 'running',
      branch: 'x',
      worktree: root,
      baseCommit: 'abc',
      createdAt: task.createdAt,
    } satisfies Run)
    store.event('r', 'user', 'Olá')
    store.stream('r', 'm', 'a')
    store.stream('r', 'm', 'abc')
    store.close()
    store = new Store(filename)
    expect(store.get<Task>('tasks', 't')).toEqual(task)
    expect(store.get<Run>('runs', 'r').status).toBe('interrupted')
    expect(store.events('r').map((e) => e.text)).toEqual(['Olá', 'abc'])
    store.close()
  })
  it('rejeita prazo inválido, estado desconhecido e prompts vazios', () => {
    expect(
      schemas.saveTask.safeParse({
        projectId: 'p',
        title: 'x',
        description: '',
        status: 'todo',
        dueDate: '2026-02-31',
      }).success,
    ).toBe(false)
    expect(
      schemas.saveTask.safeParse({
        projectId: 'p',
        title: 'x',
        description: '',
        status: 'other',
        dueDate: '',
      }).success,
    ).toBe(false)
    expect(
      schemas.startRun.safeParse({
        projectId: 'p',
        provider: 'codex',
        model: '',
        autonomy: 'approve',
        prompt: ' ',
      }).success,
    ).toBe(false)
  })
})
describe('Git do projeto', () => {
  it('permite execução sem commits e calcula diff no diretório do projeto', async () => {
    const root = await scratch()
    await git(root, ['init', '-b', 'main'])
    expect((await gitStatus(root)).ready).toBe(true)
    expect(await gitHeadInfo(root)).toEqual({ branch: '', baseCommit: '' })
    expect(await projectDiff(root)).toContain('Não há diff disponível')
    await writeFile(join(root, 'code.txt'), 'base')
    await git(root, ['add', 'code.txt'])
    await git(root, [
      '-c',
      'user.name=TeraByte Test',
      '-c',
      'user.email=test@localhost',
      'commit',
      '-m',
      'base',
    ])
    const head = await gitHeadInfo(root)
    expect(head.branch).toBe('main')
    expect(head.baseCommit).toBeTruthy()
    await writeFile(join(root, 'code.txt'), 'alterado no projeto')
    await writeFile(join(root, 'novo.txt'), 'arquivo novo')
    expect((await gitStatus(root)).dirty).toBe(true)
    const diff = await projectDiff(root, head.baseCommit)
    expect(diff).toContain('+alterado no projeto')
    expect(diff).toContain('novo.txt')
  })
})
