import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { win32 } from 'node:path'
import { promisify } from 'node:util'
import type { DesktopDiscovery } from '../../shared/types'

const exec = promisify(execFile)
// Fixed script: no renderer input, prompts or paths are interpolated into PowerShell.
const inventoryScript = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); $ErrorActionPreference = 'Stop'; @(Get-AppxPackage | Where-Object { $_.Name -in @('OpenAI.ChatGPT', 'OpenAI.Codex') } | Select-Object Name, InstallLocation, Version) | ConvertTo-Json -Compress`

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
