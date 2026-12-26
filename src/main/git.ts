import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)
export async function git(cwd: string, args: string[]) {
  const result = await exec('git', ['-C', cwd, ...args], {
    windowsHide: true,
    maxBuffer: 4_000_000,
    timeout: 30000,
  })
  return result.stdout.trim()
}
export async function gitStatus(root: string) {
  try {
    await git(root, ['rev-parse', '--verify', 'HEAD'])
    const dirty = !!(await git(root, ['status', '--porcelain']))
    return {
      ready: true,
      dirty,
      message: dirty
        ? 'Há alterações locais. O agente atuará diretamente na pasta do projeto.'
        : 'Repositório Git pronto. O agente atuará diretamente na pasta do projeto.',
    }
  } catch {
    return {
      ready: true,
      dirty: false,
      message:
        'Pasta sem repositório Git com commits. O agente atuará diretamente nos arquivos do projeto.',
    }
  }
}
export async function gitHeadInfo(root: string): Promise<{ branch: string; baseCommit: string }> {
  try {
    const [baseCommit, branch] = await Promise.all([
      git(root, ['rev-parse', 'HEAD']),
      git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    ])
    return { branch, baseCommit }
  } catch {
    return { branch: '', baseCommit: '' }
  }
}
export async function projectDiff(root: string, baseCommit?: string) {
  let ref = ''
  if (baseCommit) {
    try {
      await git(root, ['rev-parse', '--verify', `${baseCommit}^{commit}`])
      ref = baseCommit
    } catch {
      ref = ''
    }
  }
  if (!ref) {
    try {
      await git(root, ['rev-parse', '--verify', 'HEAD'])
      ref = 'HEAD'
    } catch {
      return 'Repositório Git não inicializado ou sem commits. Não há diff disponível.'
    }
  }
  const [diff, untracked] = await Promise.all([
    git(root, ['diff', '--no-ext-diff', '--no-textconv', ref, '--']),
    git(root, ['ls-files', '--others', '--exclude-standard']),
  ])
  return (
    [diff, untracked ? `\nArquivos novos (não rastreados):\n${untracked}` : '']
      .filter(Boolean)
      .join('\n') || 'Nenhuma alteração no projeto.'
  )
}
