import { randomUUID } from 'node:crypto'
import { access } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import * as pty from 'node-pty'
import type { IPty } from 'node-pty'
import type { TerminalEvent, TerminalProfile, TerminalSession } from '../shared/types'
import { buildWslProfileId, isUncPath, parseWslPath, parseWslProfileId } from '../shared/wsl'
import { resolveCanonicalPath } from './files'
import { isWslExecutableAvailable, listWslDistros } from './wsl'

export interface ResolvedProfile extends TerminalProfile {
  executable: string
  args: string[]
  wslDistro?: string
}

export interface ResolvedTerminalLaunch {
  profile: ResolvedProfile
  executable: string
  args: string[]
  spawnCwd: string
  displayCwd: string
}

export function resolveTerminalLaunch(input: {
  profiles: readonly ResolvedProfile[]
  cwd: string
  profileId?: string
  defaultProfileId?: string
  hostHomeDir?: string
}): ResolvedTerminalLaunch {
  const wslCwd = parseWslPath(input.cwd)
  let profile: ResolvedProfile | undefined

  if (input.profileId) {
    profile = input.profiles.find((item) => item.id === input.profileId)
    if (!profile) {
      throw new Error('Perfil de shell desconhecido.')
    }
  } else {
    if (wslCwd) {
      const targetId = buildWslProfileId(wslCwd.distro).toLowerCase()
      profile = input.profiles.find((item) => item.id.toLowerCase() === targetId)
    }
    if (!profile && input.defaultProfileId) {
      profile = input.profiles.find((item) => item.id === input.defaultProfileId)
    }
    if (!profile) {
      profile = input.profiles.find((item) => item.isDefault) ?? input.profiles[0]
    }
  }

  if (!profile) {
    throw new Error('Perfil de shell desconhecido.')
  }

  if (profile.id === 'cmd' && (wslCwd || isUncPath(input.cwd))) {
    throw new Error(
      'O Prompt de Comando (cmd.exe) não suporta caminhos de rede ou WSL. Use o perfil WSL ou PowerShell para este projeto.',
    )
  }

  const profileWslDistro = profile.wslDistro ?? parseWslProfileId(profile.id)
  if (profileWslDistro) {
    const args = ['-d', profileWslDistro]
    let spawnCwd = input.cwd

    if (wslCwd) {
      if (wslCwd.distro.toLowerCase() === profileWslDistro.toLowerCase()) {
        args.push('--cd', wslCwd.linuxPath)
      }
      // ConPTY/CreateProcess on Windows is more reliable with a local host cwd when launching wsl.exe.
      spawnCwd = input.hostHomeDir ?? homedir()
    } else if (isUncPath(input.cwd)) {
      spawnCwd = input.hostHomeDir ?? homedir()
    }

    return {
      profile,
      executable: profile.executable,
      args,
      spawnCwd,
      displayCwd: input.cwd,
    }
  }

  return {
    profile,
    executable: profile.executable,
    args: [...profile.args],
    spawnCwd: input.cwd,
    displayCwd: input.cwd,
  }
}

interface InternalSession {
  info: TerminalSession
  pty: IPty | null
  buffer: string
  pending: string
  flushTimer?: ReturnType<typeof setTimeout>
}

const MAX_BUFFER_CHARS = 128_000
const MAX_SESSIONS_TOTAL = 24
const FLUSH_INTERVAL_MS = 16
const FLUSH_IMMEDIATE_CHARS = 16_384

async function exists(filePath: string): Promise<boolean> {
  if (!filePath) return false
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

async function firstExisting(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate
  }
  return null
}

async function detectProfiles(): Promise<ResolvedProfile[]> {
  const profiles: ResolvedProfile[] = []

  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows'
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'

    const pwsh = await firstExisting([
      join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
      join(programFiles, 'PowerShell', '7-preview', 'pwsh.exe'),
    ])
    if (pwsh) {
      profiles.push({
        id: 'pwsh',
        name: 'PowerShell 7',
        executable: pwsh,
        args: ['-NoLogo'],
        isDefault: false,
      })
    }

    const powershell = await firstExisting([
      join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ])
    if (powershell) {
      profiles.push({
        id: 'powershell',
        name: 'PowerShell',
        executable: powershell,
        args: ['-NoLogo'],
        isDefault: false,
      })
    }

    const cmd = await firstExisting([
      process.env.COMSPEC || '',
      join(systemRoot, 'System32', 'cmd.exe'),
    ])
    if (cmd) {
      profiles.push({
        id: 'cmd',
        name: 'Prompt de Comando',
        executable: cmd,
        args: [],
        isDefault: false,
      })
    }

    const gitBash = await firstExisting([
      join(programFiles, 'Git', 'bin', 'bash.exe'),
      join(programFilesX86, 'Git', 'bin', 'bash.exe'),
    ])
    if (gitBash) {
      profiles.push({
        id: 'git-bash',
        name: 'Git Bash',
        executable: gitBash,
        args: ['--login', '-i'],
        isDefault: false,
      })
    }

    const wslExe = await isWslExecutableAvailable()
    if (wslExe) {
      const distros = await listWslDistros()
      for (const distro of distros) {
        profiles.push({
          id: buildWslProfileId(distro.name),
          name: `WSL (${distro.name})`,
          executable: wslExe,
          args: ['-d', distro.name],
          wslDistro: distro.name,
          isDefault: false,
        })
      }
    }

    if (profiles.length > 0) {
      profiles[0].isDefault = true
    }
    return profiles
  }

  const userShell = process.env.SHELL
  const candidates: Array<{ id: string; name: string; path: string; args: string[] }> = []
  if (userShell) {
    const shellName = basename(userShell)
    candidates.push({
      id: shellName,
      name: shellName,
      path: userShell,
      args: ['-l'],
    })
  }
  for (const [id, name, path] of [
    ['zsh', 'zsh', '/bin/zsh'],
    ['bash', 'bash', '/bin/bash'],
    ['sh', 'sh', '/bin/sh'],
  ] as const) {
    if (!candidates.some((item) => item.path === path)) {
      candidates.push({ id, name, path, args: [] })
    }
  }

  for (const candidate of candidates) {
    if (await exists(candidate.path)) {
      profiles.push({
        id: candidate.id,
        name: candidate.name,
        executable: candidate.path,
        args: candidate.args,
        isDefault: profiles.length === 0,
      })
    }
  }

  return profiles
}

function appendBuffer(current: string, chunk: string): string {
  const next = current + chunk
  if (next.length <= MAX_BUFFER_CHARS) return next
  return next.slice(next.length - MAX_BUFFER_CHARS)
}

export class Terminals {
  private readonly sessions = new Map<string, InternalSession>()
  private profilesCache?: Promise<ResolvedProfile[]>

  constructor(private readonly onEvent: (event: TerminalEvent) => void) {}

  private loadProfiles(): Promise<ResolvedProfile[]> {
    if (!this.profilesCache) {
      this.profilesCache = detectProfiles()
    }
    return this.profilesCache
  }

  async profiles(preferredDefaultId?: string): Promise<TerminalProfile[]> {
    const detected = await this.loadProfiles()
    const hasPreferred = Boolean(
      preferredDefaultId && detected.some((item) => item.id === preferredDefaultId),
    )
    return detected.map(({ id, name, isDefault }) => ({
      id,
      name,
      isDefault: hasPreferred ? id === preferredDefaultId : isDefault,
    }))
  }

  list(projectId?: string): TerminalSession[] {
    const list: TerminalSession[] = []
    for (const session of this.sessions.values()) {
      if (!projectId || session.info.projectId === projectId) {
        list.push({ ...session.info })
      }
    }
    return list
  }

  buffer(terminalId: string): string {
    const session = this.sessions.get(terminalId)
    if (!session) throw new Error('Terminal não encontrado.')
    return session.buffer
  }

  async create(input: {
    projectId: string
    cwd: string
    profileId?: string
    defaultProfileId?: string
    cols: number
    rows: number
  }): Promise<TerminalSession> {
    if (this.sessions.size >= MAX_SESSIONS_TOTAL) {
      throw new Error('Limite de terminais abertos atingido. Feche algum terminal antes de abrir outro.')
    }

    const detected = await this.loadProfiles()
    if (detected.length === 0) {
      throw new Error('Nenhum shell compatível foi encontrado neste sistema.')
    }

    const cwd = await resolveCanonicalPath(input.cwd)
    const launch = resolveTerminalLaunch({
      profiles: detected,
      cwd,
      profileId: input.profileId,
      defaultProfileId: input.defaultProfileId,
    })

    const id = randomUUID()
    const env: Record<string, string> = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === 'string') env[key] = value
    }
    env.TERM = 'xterm-256color'
    env.COLORTERM = 'truecolor'

    const child = pty.spawn(launch.executable, launch.args, {
      name: 'xterm-256color',
      cols: input.cols,
      rows: input.rows,
      cwd: launch.spawnCwd,
      env,
      useConpty: process.platform === 'win32',
    })

    const info: TerminalSession = {
      id,
      projectId: input.projectId,
      profileId: launch.profile.id,
      title: launch.profile.name,
      cwd: launch.displayCwd,
      pid: child.pid,
      status: 'running',
      createdAt: new Date().toISOString(),
    }

    const session: InternalSession = {
      info,
      pty: child,
      buffer: '',
      pending: '',
    }

    this.sessions.set(id, session)

    const flush = () => {
      if (session.flushTimer) {
        clearTimeout(session.flushTimer)
        session.flushTimer = undefined
      }
      if (!session.pending) return
      const data = session.pending
      session.pending = ''
      this.onEvent({ type: 'data', terminalId: id, data })
    }

    child.onData((chunk) => {
      session.buffer = appendBuffer(session.buffer, chunk)
      session.pending += chunk
      if (session.pending.length >= FLUSH_IMMEDIATE_CHARS) {
        flush()
      } else if (!session.flushTimer) {
        session.flushTimer = setTimeout(flush, FLUSH_INTERVAL_MS)
      }
    })

    child.onExit(({ exitCode, signal }) => {
      flush()
      session.pty = null
      session.info = {
        ...session.info,
        status: 'exited',
        exitCode,
      }
      this.onEvent({
        type: 'exit',
        terminalId: id,
        exitCode,
        signal,
      })
    })

    return { ...info }
  }

  write(terminalId: string, data: string): void {
    const session = this.sessions.get(terminalId)
    if (!session) throw new Error('Terminal não encontrado.')
    if (!session.pty || session.info.status !== 'running') return
    session.pty.write(data)
  }

  resize(terminalId: string, cols: number, rows: number): void {
    const session = this.sessions.get(terminalId)
    if (!session) throw new Error('Terminal não encontrado.')
    if (!session.pty || session.info.status !== 'running') return
    try {
      session.pty.resize(cols, rows)
    } catch {
      /* Ignore resize races if PTY is closing. */
    }
  }

  clearBuffer(terminalId: string): void {
    const session = this.sessions.get(terminalId)
    if (!session) throw new Error('Terminal não encontrado.')
    session.buffer = ''
  }

  kill(terminalId: string): void {
    const session = this.sessions.get(terminalId)
    if (!session) return
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = undefined
    }
    this.sessions.delete(terminalId)
    if (session.pty) {
      try {
        session.pty.kill()
      } catch {
        /* Process may already have exited. */
      }
      session.pty = null
    }
  }

  closeAll(): void {
    for (const id of [...this.sessions.keys()]) {
      this.kill(id)
    }
  }
}
