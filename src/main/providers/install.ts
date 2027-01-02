import { app } from 'electron'
import { execFile } from 'node:child_process'
import { access, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { Provider } from '../../shared/types'

const exec = promisify(execFile)
const active = new Set<Provider>()

const INSTALLABLE_PACKAGES: Partial<Record<Provider, { pkg: string; binRel: string[] }>> = {
  codex: { pkg: '@openai/codex', binRel: ['@openai', 'codex', 'bin', 'codex.js'] },
  claude: { pkg: '@anthropic-ai/claude-code', binRel: ['@anthropic-ai', 'claude-code', 'cli.js'] },
  opencode: { pkg: 'opencode-ai', binRel: ['opencode-ai', 'bin', 'opencode'] },
}

export function managedCliPath(provider: Provider): string {
  const entry = INSTALLABLE_PACKAGES[provider]
  if (!entry) return ''
  const root = join(app.getPath('userData'), 'cli', 'node_modules')
  return join(root, ...entry.binRel)
}

export async function installProvider(provider: Provider): Promise<void> {
  if (provider === 'antigravity')
    throw new Error(
      'A Antigravity CLI (agy) deve ser instalada diretamente no sistema. Depois de instalar, clique em Verificar novamente.',
    )
  if (provider === 'local')
    throw new Error(
      'Instale um servidor local (como Ollama ou LM Studio) no sistema e clique em Verificar novamente.',
    )
  const entry = INSTALLABLE_PACKAGES[provider]
  if (!entry) throw new Error('Este provedor não suporta instalação automática pelo Tera.')
  if (active.has(provider)) throw new Error('Instalação já em andamento.')
  active.add(provider)
  try {
    const node = process.platform === 'win32' ? 'node.exe' : 'node'
    const found = await exec(process.platform === 'win32' ? 'where.exe' : 'which', [node], {
      windowsHide: true,
    })
    const executable = found.stdout.split(/\r?\n/).find(Boolean)
    if (!executable) throw new Error('Node.js é necessário para instalar a CLI.')
    const npmCli = join(dirname(executable), 'node_modules', 'npm', 'bin', 'npm-cli.js')
    await access(npmCli)
    const prefix = join(app.getPath('userData'), 'cli')
    await mkdir(prefix, { recursive: true })
    await exec(
      executable,
      [
        npmCli,
        'install',
        '--prefix',
        prefix,
        '--no-audit',
        '--no-fund',
        entry.pkg,
      ],
      {
        windowsHide: true,
        timeout: 300000,
        maxBuffer: 100000,
        env: { ...process.env, npm_config_update_notifier: 'false' },
      },
    )
  } catch {
    throw new Error(
      'A instalação não foi concluída. Verifique a conexão, o Node.js e o espaço em disco.',
    )
  } finally {
    active.delete(provider)
  }
}
