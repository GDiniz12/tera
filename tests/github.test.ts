import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { git } from '../src/main/git'
import {
  command,
  repositoryState,
  mutateRepository,
  githubRepository,
  githubState,
  createPull,
  withRepositoryLock,
} from '../src/main/github'
import { schemas } from '../src/shared/validation'
const directories: string[] = []
async function repo(initial = true) {
  const root = await mkdtemp(join(tmpdir(), 'terabyte-github-'))
  directories.push(root)
  await git(root, ['init', '-b', 'main'])
  await git(root, ['config', 'user.name', 'TeraByte Test'])
  await git(root, ['config', 'user.email', 'test@localhost'])
  await git(root, ['config', 'commit.gpgsign', 'false'])
  if (initial) {
    await writeFile(join(root, 'base.txt'), 'base')
    await git(root, ['add', '.'])
    await git(root, ['commit', '-m', 'initial'])
  }
  return root
}
afterEach(async () => {
  for (const path of directories.splice(0)) {
    if (!resolve(path).startsWith(join(tmpdir(), 'terabyte-github-')))
      throw new Error('Unsafe cleanup')
    await rm(path, { recursive: true, force: true })
  }
})
describe('GitHub e Git isolados por projeto', () => {
  it('aceita somente remotos github.com sem credenciais', () => {
    expect(githubRepository('git@github.com:owner/repo.git')).toBe('owner/repo')
    expect(githubRepository('https://github.com/owner/repo')).toBe('owner/repo')
    expect(githubRepository('ssh://git@github.com/owner/repo.git')).toBe('owner/repo')
    for (const url of [
      'https://token@github.com/a/b',
      'https://github.com.evil/a/b',
      'file:///a/b',
      'https://github.com/a/..',
    ])
      expect(githubRepository(url)).toBeNull()
  })
  it('recusa subpastas e flags recebidas pelo IPC', async () => {
    const root = await repo()
    await mkdir(join(root, 'child'))
    await expect(repositoryState(join(root, 'child'))).rejects.toThrow('raiz')
    expect(
      schemas.repositoryMutate.safeParse({
        projectId: 'p',
        revision: 'a'.repeat(64),
        action: { kind: 'createBranch', branch: '--help' },
      }).success,
    ).toBe(false)
    expect(schemas.githubOpen.safeParse({ projectId: 'p', number: -1 }).success).toBe(false)
  })
  it('prepara nomes literais, preserva mudanças não preparadas e impede revisão obsoleta', async () => {
    const root = await repo(),
      other = await repo()
    const name = 'file [1].txt'
    await writeFile(join(root, name), 'first')
    const old = await repositoryState(root)
    await writeFile(join(root, name), 'second')
    await expect(
      mutateRepository(root, old.revision, { kind: 'stage', path: name }),
    ).rejects.toThrow('mudou')
    await mutateRepository(root, (await repositoryState(root)).revision, {
      kind: 'stage',
      path: name,
    })
    await writeFile(join(root, name), 'third')
    const state = await repositoryState(root)
    await mutateRepository(root, state.revision, {
      kind: 'commit',
      message: 'literal $() ` text\n\nbody',
    })
    expect(await git(root, ['show', `HEAD:${name}`])).toBe('second')
    expect(await readFile(join(root, name), 'utf8')).toBe('third')
    expect((await repositoryState(other)).files).toEqual([])
    await expect(
      mutateRepository(root, (await repositoryState(root)).revision, {
        kind: 'stage',
        path: '../outside',
      }),
    ).rejects.toThrow('não pertence')
  })
  it('permite primeiro commit, retirar do index e gerenciar branches sem descartar arquivos', async () => {
    const root = await repo(false)
    await writeFile(join(root, 'first.txt'), 'content')
    const act = async (action: Parameters<typeof mutateRepository>[2]) =>
      mutateRepository(root, (await repositoryState(root)).revision, action)
    await act({ kind: 'stage', path: 'first.txt' })
    await act({ kind: 'unstage', path: 'first.txt' })
    expect((await repositoryState(root)).files[0].index).toBe('?')
    await act({ kind: 'stage', path: 'first.txt' })
    await act({ kind: 'commit', message: 'first' })
    await act({ kind: 'createBranch', branch: 'feature/test' })
    expect((await repositoryState(root)).branch).toBe('feature/test')
    await writeFile(join(root, 'first.txt'), 'dirty')
    await expect(act({ kind: 'switchBranch', branch: 'main' })).rejects.toThrow('alterações')
    await act({ kind: 'stage', path: 'first.txt' })
    await act({ kind: 'commit', message: 'feature' })
    await act({ kind: 'switchBranch', branch: 'main' })
    await expect(act({ kind: 'deleteBranch', branch: 'feature/test' })).rejects.toThrow()
    expect((await repositoryState(root)).branches).toContain('feature/test')
  })
  it('serializa operações e libera bloqueios após falha', async () => {
    const root = await repo()
    await withRepositoryLock(root, async () => {
      await expect(withRepositoryLock(root, async () => 1)).rejects.toThrow('Já há')
    })
    await expect(
      withRepositoryLock(root, async () => {
        throw new Error('failed')
      }),
    ).rejects.toThrow('failed')
    expect(await withRepositoryLock(root, async () => 2)).toBe(2)
  })
  it('distingue CLI ausente, autenticação inválida e lista real via protocolo controlado', async () => {
    const root = await repo()
    expect(
      (
        await githubState(root, async () => {
          throw new Error('secret')
        })
      ).available,
    ).toBe(false)
    const disconnected = await githubState(root, async (_, args) => {
      if (args[0] === '--version') return 'gh'
      throw new Error('token')
    })
    expect(disconnected.error).toContain('gh auth login')
    expect(JSON.stringify(disconnected)).not.toContain('token')
    await git(root, ['remote', 'add', 'origin', 'https://github.com/owner/repo.git'])
    const result = await githubState(root, async (_, args) => {
      if (args[0] === '--version') return 'gh'
      if (args.includes('user')) return '{"login":"tester"}'
      if (args[0] === 'pr')
        return '[{"number":1,"title":"Real response fixture","state":"OPEN","isDraft":true,"headRefName":"feature","baseRefName":"main","author":{"login":"tester"}}]'
      return '{"default_branch":"main"}'
    })
    expect(result.login).toBe('tester')
    expect(result.pulls[0].number).toBe(1)
  })
  it('cria PR apenas com branch publicada e envia corpo JSON sem push implícito', async () => {
    const root = await repo()
    await git(root, ['remote', 'add', 'origin', 'https://github.com/owner/repo.git'])
    const state = await repositoryState(root)
    const input = {
      projectId: 'p',
      revision: state.revision,
      repository: 'owner/repo',
      base: 'develop',
      title: 'Title',
      body: 'line one\nline two',
    }
    const calls: string[][] = []
    const number = await createPull(root, input, async (_, args, body) => {
      calls.push(args)
      if (args.includes('POST')) {
        expect(JSON.parse(body!)).toMatchObject({ draft: true, body: input.body })
        return '{"number":42}'
      }
      return JSON.stringify({ sha: state.head })
    })
    expect(number).toBe(42)
    expect(calls).toHaveLength(2)
    expect(calls.every((args) => args[0] === 'api')).toBe(true)
    await expect(createPull(root, input, async () => '{"sha":"different"}')).rejects.toThrow(
      'Envie os commits',
    )
  })
  it('não expõe stderr ou argumentos em erros', async () => {
    await expect(command('git', await repo(), ['invalid-secret-command'])).rejects.not.toThrow(
      'secret',
    )
  })
})
