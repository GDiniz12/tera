import { spawn, execFile, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { DesktopDiscovery, Provider } from '../../shared/types'
import { discoverDesktop } from './desktop'
const exec = promisify(execFile)
export interface Command {
  source?: 'desktop' | 'cli' | 'custom'
  executable: string
  args: string[]
  path: string
}
export async function resolveCommand(
  provider: Provider,
  configured: string,
  desktop?: DesktopDiscovery,
): Promise<Command> {
  let path = configured.trim()
  if (!path && provider === 'codex') {
    const detected = desktop ?? (await discoverDesktop())
    if (detected.runtimePath) {
      await access(detected.runtimePath)
      return {
        executable: detected.runtimePath,
        args: [],
        path: detected.runtimePath,
        source: 'desktop',
      }
    }
  }
  const source = path ? 'custom' : 'cli'
  if (!path) {
    const { managedCliPath } = await import('./install')
    const candidate = managedCliPath(provider)
    if (candidate) {
      try {
        await access(candidate)
        path = candidate
      } catch {
        /* Try system installations. */
      }
    }
  }
  if (!path) {
    const names = provider === 'antigravity' ? ['agy', 'antigravity'] : ['codex']
    for (const name of names) {
      try {
        const found = await exec(process.platform === 'win32' ? 'where.exe' : 'which', [name], {
          windowsHide: true,
        })
        const matches = found.stdout.split(/\r?\n/).filter(Boolean)
        path =
          (process.platform === 'win32'
            ? matches.find((p) => /\.(exe|cmd)$/i.test(p))
            : matches[0]) ??
          matches[0] ??
          ''
        if (path) break
      } catch {
        /* Try next binary name or fallback installation. */
      }
    }
    if (!path && process.platform === 'win32' && provider === 'antigravity') {
      const candidates = [
        process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : '',
        process.env.USERPROFILE ? join(process.env.USERPROFILE, '.local', 'bin', 'agy.exe') : '',
      ].filter(Boolean)
      for (const candidate of candidates) {
        try {
          await access(candidate)
          path = candidate
          break
        } catch {
          /* Try next Antigravity binary path. */
        }
      }
    }
  }
  if (!path || !isAbsolute(path)) throw new Error(`Informe o caminho absoluto da CLI ${provider}.`)
  await access(path)
  if (/\.(cmd|ps1)$/i.test(path)) {
    if (provider !== 'codex')
      throw new Error(
        'Não foi possível localizar o entrypoint npm desta CLI. Configure o caminho absoluto do arquivo .js ou executável nativo.',
      )
    // Run npm's JavaScript entry point directly. Never interpolate user input into cmd.exe.
    const dir = dirname(path)
    const packageName = '@openai/codex'
    let candidate = ''
    for (const packageRoot of [
      join(dir, 'node_modules', packageName),
      join(dir, '..', packageName),
    ]) {
      try {
        const metadata = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
        const entry = typeof metadata.bin === 'string' ? metadata.bin : metadata.bin?.[provider]
        if (typeof entry === 'string') {
          const file = resolve(packageRoot, entry)
          await access(file)
          candidate = file
          break
        }
      } catch {
        /* Try the next known npm/pnpm layout. */
      }
    }
    if (!candidate)
      throw new Error(
        'Não foi possível localizar o entrypoint npm desta CLI. Configure o caminho absoluto do arquivo .js ou executável nativo.',
      )
    const found = await exec('where.exe', ['node.exe'], { windowsHide: true })
    const node = found.stdout.split(/\r?\n/).find(Boolean)!
    return { executable: node, args: [candidate], path, source }
  }
  if (/\.(js|mjs)$/i.test(path)) {
    await readFile(path, 'utf8')
    const found = await exec(process.platform === 'win32' ? 'where.exe' : 'which', ['node'], {
      windowsHide: true,
    })
    return { executable: found.stdout.split(/\r?\n/)[0], args: [path], path, source }
  }
  return { executable: path, args: [], path, source }
}
export async function inspectCommand(command: Command, args: string[]) {
  try {
    const { stdout, stderr } = await exec(command.executable, [...command.args, ...args], {
      windowsHide: true,
      timeout: 20000,
      maxBuffer: 1_000_000,
    })
    return [stdout, stderr].filter(Boolean).join('\n').trim()
  } catch (error: any) {
    if (args.includes('--help') && (error.stdout || error.stderr)) {
      return [error.stdout, error.stderr].filter(Boolean).join('\n').trim()
    }
    throw error
  }
}
export function spawnCommand(
  command: Command,
  args: string[],
  cwd: string,
): ChildProcessWithoutNullStreams {
  return spawn(command.executable, [...command.args, ...args], {
    cwd,
    windowsHide: true,
    shell: false,
    stdio: 'pipe',
    detached: process.platform !== 'win32',
  })
}
export function killTree(child: ChildProcessWithoutNullStreams) {
  if (!child.pid || child.exitCode !== null) return
  if (process.platform === 'win32') {
    execFile(
      'taskkill.exe',
      ['/pid', String(child.pid), '/t', '/f'],
      { windowsHide: true },
      () => {},
    )
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill()
    }
  }
}
