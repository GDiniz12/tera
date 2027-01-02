import { execFile } from 'node:child_process'
import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { buildWslUncPath } from '../shared/wsl'

const execFileAsync = promisify(execFile)

export interface WslDistroInfo {
  name: string
  isDefault: boolean
  state: string
  version: number
  rootPath: string
}

const IGNORED_WSL_DISTROS = new Set(['docker-desktop', 'docker-desktop-data'])

export function decodeWslOutput(buffer: Buffer): string {
  if (buffer.length === 0) return ''
  const hasNullBytes = buffer.includes(0)
  const text = hasNullBytes ? buffer.toString('utf16le') : buffer.toString('utf8')
  return text.replace(/^\uFEFF/, '')
}

export function parseWslListVerbose(raw: string): WslDistroInfo[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\0/g, '').trimEnd())
    .filter((line) => line.trim().length > 0)

  const distros: WslDistroInfo[] = []
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    // Skip header line (localized, e.g., "NAME STATE VERSION" or "NOME ESTADO VERSÃO").
    if (index === 0 && !trimmed.startsWith('*') && /\b(NAME|NOME)\b/i.test(trimmed)) {
      continue
    }

    const match = /^(\*)?\s*(.+?)\s{2,}(\S+)\s+(\d+)\s*$/.exec(line)
    if (!match) continue

    const isDefault = Boolean(match[1])
    const name = match[2].trim()
    const state = match[3].trim()
    const version = Number.parseInt(match[4], 10)
    if (!name || IGNORED_WSL_DISTROS.has(name.toLowerCase())) continue

    distros.push({
      name,
      isDefault,
      state,
      version: Number.isFinite(version) ? version : 2,
      rootPath: buildWslUncPath(name),
    })
  }

  return distros
}

export function resolveWslExecutablePath(): string {
  const systemRoot = process.env.SystemRoot || 'C:\\Windows'
  return join(systemRoot, 'System32', 'wsl.exe')
}

export async function isWslExecutableAvailable(): Promise<string | null> {
  if (process.platform !== 'win32') return null
  const wslExe = resolveWslExecutablePath()
  try {
    await access(wslExe)
    return wslExe
  } catch {
    return null
  }
}

export async function listWslDistros(): Promise<WslDistroInfo[]> {
  const wslExe = await isWslExecutableAvailable()
  if (!wslExe) return []

  try {
    const { stdout } = await execFileAsync(wslExe, ['-l', '-v'], {
      windowsHide: true,
      encoding: 'buffer',
      timeout: 5000,
      maxBuffer: 1_000_000,
    })
    return parseWslListVerbose(decodeWslOutput(stdout))
  } catch {
    return []
  }
}

export async function resolveWslDistroHomeUncPath(distro: string): Promise<string> {
  const rootPath = buildWslUncPath(distro)
  const wslExe = await isWslExecutableAvailable()

  if (wslExe) {
    try {
      const { stdout } = await execFileAsync(
        wslExe,
        ['-d', distro, '--', 'sh', '-lc', 'printf %s "$HOME"'],
        {
          windowsHide: true,
          encoding: 'buffer',
          timeout: 8000,
          maxBuffer: 64_000,
        },
      )
      const homeLinux = decodeWslOutput(stdout).trim()
      if (homeLinux.startsWith('/')) {
        const candidate = buildWslUncPath(distro, homeLinux)
        try {
          await access(candidate)
          return candidate
        } catch {
          /* Fall through to /home inspection. */
        }
      }
    } catch {
      /* Fall through to /home inspection. */
    }
  }

  try {
    const homeContainer = buildWslUncPath(distro, '/home')
    const entries = await readdir(homeContainer, { withFileTypes: true })
    const userDirs = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    if (userDirs.length === 1) {
      return buildWslUncPath(distro, `/home/${userDirs[0].name}`)
    }
    return homeContainer
  } catch {
    return rootPath
  }
}
