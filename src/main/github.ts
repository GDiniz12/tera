import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { realpath, readFile, lstat, readlink } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { z } from 'zod'
import type {
  GitHubState,
  RepositoryState,
  RepositoryAction,
  PullRequestInput,
} from '../shared/types'

// Never forward subprocess errors: they can contain remote URLs, credentials or file contents.
export function command(
  executable: string,
  cwd: string,
  args: string[],
  input?: string,
): Promise<string> {
  return new Promise((accept, reject) => {
    const env = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
    }
    for (const key of Object.keys(env)) {
      if (
        /^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG.*)$/.test(
          key,
        )
      )
        delete env[key as keyof typeof env]
    }
    const child = execFile(
      executable,
      args,
      { cwd, env, windowsHide: true, timeout: 60000, maxBuffer: 8_000_000 },
      (error, stdout) => {
        if (error)
          reject(
            new Error(
              executable === 'git'
                ? 'Git não concluiu a operação. Verifique conflitos, identidade de commit, permissões e autenticação do remoto no terminal.'
                : 'GitHub CLI não concluiu a operação. Verifique sua conexão, autenticação e permissões com gh auth status.',
            ),
          )
        else accept(stdout)
      },
    )
    child.stdin?.on('error', () => {
      /* Process exit is handled above. */
    })
    child.stdin?.end(input)
  })
}
const local = (root: string, args: string[]) =>
  command('git', root, ['--no-optional-locks', ...args])
export async function assertRepository(root: string) {
  const top = (await local(root, ['rev-parse', '--show-toplevel'])).trim()
  if (resolve(await realpath(top)) !== resolve(await realpath(root)))
    throw new Error('Abra a raiz do repositório Git, não uma subpasta.')
}
export function githubRepository(remote: string): string | null {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
      remote.trim(),
    )
  if (!match || [match[1], match[2]].some((part) => part === '.' || part === '..')) return null
  return `${match[1]}/${match[2]}`
}
async function origin(root: string) {
  return (await local(root, ['remote', 'get-url', 'origin']).catch(() => '')).trim()
}
export function parseStatus(raw: string): RepositoryState['files'] {
  const entries = raw.split('\0'),
    files: RepositoryState['files'] = []
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i]
    if (!item) continue
    // Disable rename detection in status so each path can be staged independently.
    files.push({ path: item.slice(3), index: item[0], working: item[1] })
  }
  return files
}
export async function repositoryState(root: string): Promise<RepositoryState> {
  await assertRepository(root)
  const [branch, head, raw, refs, stagedDiff, diff, remote] = await Promise.all([
    local(root, ['symbolic-ref', '--short', 'HEAD']).catch(() => ''),
    local(root, ['rev-parse', '--verify', 'HEAD']).catch(() => ''),
    local(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']),
    local(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']),
    local(root, ['diff', '--cached', '--binary', '--no-ext-diff', '--no-textconv', '--']),
    local(root, ['diff', '--binary', '--no-ext-diff', '--no-textconv', '--']),
    origin(root),
  ])
  const files = parseStatus(raw)
  const hash = createHash('sha256').update(
    JSON.stringify([branch, head, raw, refs, stagedDiff, diff, remote]),
  )
  for (const file of files.filter((file) => file.index === '?')) {
    const path = join(root, file.path)
    const stat = await lstat(path)
    if (stat.isSymbolicLink()) hash.update(await readlink(path))
    else if (stat.isFile()) {
      if (stat.size > 8_000_000)
        throw new Error(
          'Arquivo novo maior que 8 MB. Prepare esse arquivo pelo terminal antes de usar a aba GitHub.',
        )
      hash.update(await readFile(path))
    }
  }
  return {
    branch: branch.trim(),
    head: head.trim(),
    revision: hash.digest('hex'),
    branches: refs.trim().split('\n').filter(Boolean),
    files,
    stagedDiff,
    repository: githubRepository(remote),
  }
}
export const repositoryLocks = new Set<string>()
export async function withRepositoryLock<T>(root: string, action: () => Promise<T>): Promise<T> {
  const key = await realpath(root)
  if (repositoryLocks.has(key))
    throw new Error('Já há uma operação Git neste projeto. Aguarde sua conclusão.')
  repositoryLocks.add(key)
  try {
    return await action()
  } finally {
    repositoryLocks.delete(key)
  }
}
export async function verifyRevision(root: string, revision: string) {
  const state = await repositoryState(root)
  if (state.revision !== revision)
    throw new Error('O repositório mudou. Atualize os dados e revise novamente antes de continuar.')
  return state
}
export async function mutateRepository(root: string, revision: string, action: RepositoryAction) {
  const state = await verifyRevision(root, revision)
  if (action.kind === 'stage' || action.kind === 'unstage') {
    if (!state.files.some((file) => file.path === action.path))
      throw new Error('Arquivo não pertence às alterações deste projeto.')
    const path = `:(literal)${action.path}`
    if (action.kind === 'stage') await local(root, ['add', '--', path])
    else if (state.head) await local(root, ['reset', 'HEAD', '--', path])
    else await local(root, ['rm', '--cached', '--', path])
    return
  }
  if (action.kind === 'commit') {
    if (!state.branch) throw new Error('Crie ou selecione uma branch antes de fazer commit.')
    if (!state.stagedDiff) throw new Error('Prepare os arquivos antes de fazer commit.')
    await command('git', root, ['commit', '--file=-'], action.message)
    return
  }
  if ('branch' in action) {
    await local(root, ['check-ref-format', '--branch', action.branch])
    if (action.branch.startsWith('-') || action.branch.startsWith('@'))
      throw new Error('Nome de branch inválido.')
    if (state.files.length)
      throw new Error('Faça commit ou resolva as alterações locais antes de gerenciar branches.')
    if (action.kind === 'createBranch') await local(root, ['switch', '-c', action.branch])
    else {
      if (!state.branches.includes(action.branch)) throw new Error('Branch local não encontrada.')
      await local(
        root,
        action.kind === 'switchBranch'
          ? ['switch', '--no-guess', action.branch]
          : ['branch', '-d', '--', action.branch],
      )
    }
    return
  }
  if (!state.repository)
    throw new Error('Configure um origin do github.com sem credenciais na URL.')
  const remote = await origin(root)
  if (action.kind === 'fetch') {
    await local(root, [
      'fetch',
      '--no-recurse-submodules',
      remote,
      '+refs/heads/*:refs/remotes/origin/*',
    ])
    return
  }
  if (!state.branch || !state.head) throw new Error('Selecione uma branch com commits.')
  if (action.kind === 'push') {
    // Explicit URL and refspec avoid pushurl, push.default and configured mirror pushes.
    await local(root, [
      '-c',
      'push.followTags=false',
      'push',
      '--no-follow-tags',
      '--recurse-submodules=no',
      remote,
      `refs/heads/${state.branch}:refs/heads/${state.branch}`,
    ])
  } else {
    if (state.files.length)
      throw new Error('Resolva as alterações locais antes de atualizar a branch.')
    await local(root, ['fetch', '--no-recurse-submodules', remote, `refs/heads/${state.branch}`])
    await local(root, ['merge', '--ff-only', 'FETCH_HEAD'])
  }
}
const pullSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  state: z.string(),
  isDraft: z.boolean(),
  headRefName: z.string(),
  baseRefName: z.string(),
  author: z.object({ login: z.string() }).nullable(),
})
export type GitHubCommand = (cwd: string, args: string[], input?: string) => Promise<string>
const gh: GitHubCommand = (cwd, args, input) => command('gh', cwd, args, input)
export async function githubState(root: string, run: GitHubCommand = gh): Promise<GitHubState> {
  const empty: GitHubState = { available: false, pulls: [] }
  try {
    await run(root, ['--version'])
  } catch {
    return { ...empty, error: 'Instale o GitHub CLI (gh) e reinicie o Tera.' }
  }
  empty.available = true
  try {
    empty.login = z
      .object({ login: z.string() })
      .parse(JSON.parse(await run(root, ['api', '--hostname', 'github.com', 'user']))).login
  } catch {
    return {
      ...empty,
      error:
        'Conecte sua conta no terminal: gh auth login --hostname github.com --web. Depois, clique em Atualizar.',
    }
  }
  try {
    await assertRepository(root)
    const repository = githubRepository(await origin(root))
    if (!repository)
      return {
        ...empty,
        error: 'O origin deste projeto não aponta para um repositório do github.com.',
      }
    const [metadata, pulls] = await Promise.all([
      run(root, ['api', '--hostname', 'github.com', `repos/${repository}`]),
      run(root, [
        'pr',
        'list',
        '--repo',
        `github.com/${repository}`,
        '--state',
        'all',
        '--limit',
        '100',
        '--json',
        'number,title,state,isDraft,headRefName,baseRefName,author',
      ]),
    ])
    return {
      ...empty,
      defaultBranch: z.object({ default_branch: z.string() }).parse(JSON.parse(metadata))
        .default_branch,
      pulls: z.array(pullSchema).parse(JSON.parse(pulls)),
    }
  } catch {
    return {
      ...empty,
      error:
        'Não foi possível carregar o repositório. Verifique o origin, acesso à conta e conexão; tente atualizar.',
    }
  }
}
export async function createPull(root: string, input: PullRequestInput, run: GitHubCommand = gh) {
  const state = await verifyRevision(root, input.revision)
  if (!state.repository || state.repository !== input.repository)
    throw new Error('O repositório remoto mudou. Atualize os dados.')
  if (!state.branch || state.branch === input.base)
    throw new Error('Selecione uma branch de origem diferente da base.')
  // REST creation never stages, commits or implicitly pushes local work.
  const remote = z
    .object({ sha: z.string() })
    .parse(
      JSON.parse(
        await run(root, [
          'api',
          '--hostname',
          'github.com',
          `repos/${state.repository}/commits/${encodeURIComponent(state.branch)}`,
        ]),
      ),
    )
  if (remote.sha !== state.head)
    throw new Error('Envie os commits da branch antes de criar o pull request.')
  const result = await run(
    root,
    [
      'api',
      '--hostname',
      'github.com',
      `repos/${state.repository}/pulls`,
      '--method',
      'POST',
      '--input',
      '-',
    ],
    JSON.stringify({
      title: input.title,
      body: input.body,
      head: state.branch,
      base: input.base,
      draft: true,
    }),
  )
  return z.object({ number: z.number().int().positive() }).parse(JSON.parse(result)).number
}
