import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import type { DesktopDiscovery } from '../../shared/types'

const exec = promisify(execFile)
// Fixed scripts: no renderer input, prompts or paths are interpolated into PowerShell.
const inventoryScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); $ErrorActionPreference = 'Stop'; @(Get-AppxPackage | Where-Object { $_.Name -in @('OpenAI.ChatGPT', 'OpenAI.Codex') } | Select-Object Name, InstallLocation, Version) | ConvertTo-Json -Compress`
const openCodeUninstallScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); $ErrorActionPreference = 'SilentlyContinue'; $paths = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'); @(Get-ItemProperty $paths | Where-Object { $_.DisplayName -match '^OpenCode(\\s|$)' } | Select-Object DisplayName, InstallLocation, DisplayIcon, DisplayVersion) | ConvertTo-Json -Compress`

export interface OpenCodeDesktopCandidate {
  packageName: string
  installDir: string
  version?: string
}

const OPENCODE_WIN_SIDECARS = [
  'opencode-cli.exe',
  'opencode-cli-x86_64-pc-windows-msvc.exe',
  'opencode-cli-aarch64-pc-windows-msvc.exe',
  'resources/opencode-cli.exe',
  'sidecars/opencode-cli.exe',
  'binaries/opencode-cli.exe',
] as const

const OPENCODE_WIN_APP_MARKERS = ['OpenCode.exe', 'opencode-desktop.exe'] as const

const OPENCODE_MAC_SIDECARS = [
  'Contents/MacOS/opencode-cli',
  'Contents/MacOS/opencode-cli-aarch64-apple-darwin',
  'Contents/MacOS/opencode-cli-x86_64-apple-darwin',
  'Contents/Resources/opencode-cli',
] as const

const OPENCODE_MAC_APP_MARKERS = ['Contents/MacOS/OpenCode', 'Contents/Info.plist'] as const

const OPENCODE_LINUX_SIDECARS = [
  'opencode-cli',
  'resources/opencode-cli',
  'sidecars/opencode-cli',
] as const

const OPENCODE_LINUX_APP_MARKERS = ['OpenCode', 'opencode-desktop'] as const

function parseDisplayIconDir(icon: unknown): string {
  if (typeof icon !== 'string') return ''
  const cleaned = icon.trim().replace(/^"/, '').replace(/,\d+$/, '').replace(/"$/, '')
  if (!/^[A-Za-z]:\\/.test(cleaned)) return ''
  return win32.dirname(cleaned)
}

export function parseOpenCodeUninstallEntries(raw: string): OpenCodeDesktopCandidate[] {
  const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, '').trim() || '[]')
  const items = Array.isArray(parsed) ? parsed : [parsed]
  const results: OpenCodeDesktopCandidate[] = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const displayName = typeof rec.DisplayName === 'string' ? rec.DisplayName.trim() : ''
    if (!/^OpenCode(\s|$)/i.test(displayName)) continue
    const rawLocation =
      typeof rec.InstallLocation === 'string' ? rec.InstallLocation.trim().replace(/[\\/]+$/, '') : ''
    const installDir = /^[A-Za-z]:\\/.test(rawLocation)
      ? rawLocation
      : parseDisplayIconDir(rec.DisplayIcon)
    if (!installDir || !/^[A-Za-z]:\\/.test(installDir)) continue
    const version =
      typeof rec.DisplayVersion === 'string' && rec.DisplayVersion.trim()
        ? rec.DisplayVersion.trim()
        : undefined
    results.push({ packageName: displayName, installDir, version })
  }
  return results.sort((a, b) =>
    (b.version ?? '').localeCompare(a.version ?? '', 'en', { numeric: true }),
  )
}

export async function inspectOpenCodeDesktopInstallations(
  candidates: OpenCodeDesktopCandidate[],
  isFile: (path: string) => Promise<boolean>,
  platform: NodeJS.Platform = process.platform,
): Promise<DesktopDiscovery> {
  const pathLib = platform === 'win32' ? win32 : posix
  const sidecars =
    platform === 'win32'
      ? OPENCODE_WIN_SIDECARS
      : platform === 'darwin'
        ? OPENCODE_MAC_SIDECARS
        : OPENCODE_LINUX_SIDECARS
  const markers =
    platform === 'win32'
      ? OPENCODE_WIN_APP_MARKERS
      : platform === 'darwin'
        ? OPENCODE_MAC_APP_MARKERS
        : OPENCODE_LINUX_APP_MARKERS

  const seen = new Set<string>()
  const unique: OpenCodeDesktopCandidate[] = []
  for (const candidate of candidates) {
    const normalized = candidate.installDir.trim().replace(/[\\/]+$/, '')
    if (!normalized) continue
    const key = platform === 'win32' ? normalized.toLowerCase() : normalized
    if (seen.has(key)) continue
    seen.add(key)
    unique.push({ ...candidate, installDir: normalized })
  }

  let detectedWithoutRuntime: OpenCodeDesktopCandidate | undefined
  for (const candidate of unique) {
    for (const rel of sidecars) {
      const runtimePath = pathLib.join(candidate.installDir, rel)
      if (await isFile(runtimePath)) {
        return {
          status: 'detected',
          packageName: candidate.packageName,
          ...(candidate.version ? { version: candidate.version } : {}),
          runtimePath,
        }
      }
    }
    if (!detectedWithoutRuntime) {
      for (const marker of markers) {
        if (await isFile(pathLib.join(candidate.installDir, marker))) {
          detectedWithoutRuntime = candidate
          break
        }
      }
    }
  }

  if (detectedWithoutRuntime) {
    return {
      status: 'detected',
      packageName: detectedWithoutRuntime.packageName,
      ...(detectedWithoutRuntime.version ? { version: detectedWithoutRuntime.version } : {}),
    }
  }
  return { status: 'not-found' }
}

function defaultOpenCodeDesktopCandidates(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
): OpenCodeDesktopCandidate[] {
  if (platform === 'win32') {
    const dirs = [
      env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, 'OpenCode') : '',
      env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, 'Programs', 'OpenCode') : '',
      env.ProgramFiles ? win32.join(env.ProgramFiles, 'OpenCode') : '',
      env['ProgramFiles(x86)'] ? win32.join(env['ProgramFiles(x86)'], 'OpenCode') : '',
      env.APPDATA ? win32.join(env.APPDATA, 'ai.opencode.desktop') : '',
    ].filter(Boolean)
    return dirs.map((installDir) => ({ packageName: 'OpenCode', installDir }))
  }
  if (platform === 'darwin') {
    return [
      { packageName: 'OpenCode', installDir: '/Applications/OpenCode.app' },
      { packageName: 'OpenCode', installDir: join(home, 'Applications', 'OpenCode.app') },
    ]
  }
  return [
    { packageName: 'OpenCode', installDir: '/opt/OpenCode' },
    { packageName: 'OpenCode', installDir: '/usr/lib/opencode' },
    { packageName: 'OpenCode', installDir: dirname('/usr/bin/opencode-cli') },
  ]
}

async function isRegularFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

export async function discoverOpenCodeDesktop(): Promise<DesktopDiscovery> {
  const candidates: OpenCodeDesktopCandidate[] = []
  if (process.platform === 'win32') {
    try {
      const { stdout } = await exec(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', openCodeUninstallScript],
        {
          windowsHide: true,
          timeout: 10000,
          maxBuffer: 256_000,
        },
      )
      candidates.push(...parseOpenCodeUninstallEntries(stdout))
    } catch {
      /* Continue checking standard installation directories. */
    }
  }
  candidates.push(...defaultOpenCodeDesktopCandidates(process.platform, process.env, homedir()))
  try {
    return await inspectOpenCodeDesktopInstallations(candidates, isRegularFile, process.platform)
  } catch {
    return { status: 'error' }
  }
}

export async function inspectDesktopPackages(
  raw: string,
  isFile: (path: string) => Promise<boolean>,
): Promise<DesktopDiscovery> {
  const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, '').trim() || '[]')
  const packages = (Array.isArray(parsed) ? parsed : [parsed])
    .filter(
      (p): p is { Name: string; InstallLocation: string; Version: string } =>
        p !== null &&
        typeof p === 'object' &&
        ['OpenAI.ChatGPT', 'OpenAI.Codex'].includes(p.Name) &&
        typeof p.InstallLocation === 'string' &&
        /^[A-Za-z]:\\/.test(p.InstallLocation) &&
        typeof p.Version === 'string',
    )
    .sort((a, b) => b.Version.localeCompare(a.Version, 'en', { numeric: true }))
  for (const pkg of packages) {
    for (const relative of ['app/resources/codex.exe', 'resources/codex.exe']) {
      const runtimePath = win32.join(pkg.InstallLocation, relative)
      if (await isFile(runtimePath)) {
        return { status: 'detected', packageName: pkg.Name, version: pkg.Version, runtimePath }
      }
    }
  }
  return packages.length
    ? { status: 'detected', packageName: packages[0].Name, version: packages[0].Version }
    : { status: 'not-found' }
}

export async function discoverDesktop(): Promise<DesktopDiscovery> {
  if (process.platform !== 'win32') return { status: 'unsupported' }
  try {
    const { stdout } = await exec(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', inventoryScript],
      {
        windowsHide: true,
        timeout: 10000,
        maxBuffer: 256_000,
      },
    )
    return await inspectDesktopPackages(stdout, async (path) => {
      try {
        return (await stat(path)).isFile()
      } catch {
        return false
      }
    })
  } catch {
    return { status: 'error' }
  }
}
