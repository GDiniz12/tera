import { execFile } from 'node:child_process'
import { statfs } from 'node:fs/promises'
import os from 'node:os'
import { promisify } from 'node:util'
import type { SystemDiskMetrics, SystemMetrics } from '../shared/types'

const execFileAsync = promisify(execFile)

interface CpuTimesSnapshot {
  idle: number
  total: number
}

export interface DiscoveredDrive {
  mount: string
  label: string
}

export interface DiskStatResult {
  bsize: number
  blocks: number
  bfree: number
  bavail: number
}

export interface SystemMetricsDeps {
  cpus?: () => os.CpuInfo[]
  totalmem?: () => number
  freemem?: () => number
  platform?: NodeJS.Platform
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  discoverDrives?: () => Promise<DiscoveredDrive[]>
  statDrive?: (path: string) => Promise<DiskStatResult>
}

const DRIVE_DISCOVERY_TTL_MS = 60_000
const INITIAL_CPU_SAMPLE_MS = 120
const MIN_CPU_DELTA_INTERVAL_MS = 50

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10))
}

function summarizeCpuTimes(cpus: os.CpuInfo[]): CpuTimesSnapshot {
  let idle = 0
  let total = 0
  for (const cpu of cpus) {
    const t = cpu.times
    idle += t.idle
    total += t.user + t.nice + t.sys + t.idle + t.irq
  }
  return { idle, total }
}

function normalizeDriveMount(deviceId: string): string {
  const trimmed = deviceId.trim().toUpperCase()
  if (/^[A-Z]:\\?$/.test(trimmed)) return `${trimmed[0]}:`
  return trimmed
}

export function parseWindowsDrivesJson(stdout: string): DiscoveredDrive[] {
  const trimmed = stdout.trim()
  if (!trimmed) return []
  try {
    const parsed: unknown = JSON.parse(trimmed)
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    const seen = new Set<string>()
    const drives: DiscoveredDrive[] = []
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const record = row as { DeviceID?: unknown; VolumeName?: unknown }
      if (typeof record.DeviceID !== 'string') continue
      const mount = normalizeDriveMount(record.DeviceID)
      if (!mount || seen.has(mount)) continue
      seen.add(mount)
      const label = typeof record.VolumeName === 'string' ? record.VolumeName.trim() : ''
      drives.push({ mount, label })
    }
    drives.sort((a, b) => a.mount.localeCompare(b.mount))
    return drives
  } catch {
    return []
  }
}

async function discoverWindowsFixedDrives(): Promise<DiscoveredDrive[]> {
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,VolumeName | ConvertTo-Json -Compress",
      ],
      { timeout: 5_000, windowsHide: true },
    )
    const drives = parseWindowsDrivesJson(stdout)
    if (drives.length > 0) return drives
  } catch {
    // Fallback below if CIM/PowerShell is unavailable.
  }
  const systemDrive = normalizeDriveMount(process.env.SystemDrive || 'C:')
  return [{ mount: systemDrive || 'C:', label: '' }]
}

export class SystemMetricsCollector {
  private readonly cpusFn: () => os.CpuInfo[]
  private readonly totalmemFn: () => number
  private readonly freememFn: () => number
  private readonly platform: NodeJS.Platform
  private readonly nowFn: () => number
  private readonly sleepFn: (ms: number) => Promise<void>
  private readonly discoverDrivesFn: () => Promise<DiscoveredDrive[]>
  private readonly statDriveFn: (path: string) => Promise<DiskStatResult>

  private lastCpuSample: CpuTimesSnapshot | null = null
  private lastCpuSampleAt = 0
  private lastCpuUsagePercent = 0
  private cachedDrives: DiscoveredDrive[] | null = null
  private cachedDrivesAt = 0
  private pendingDriveDiscovery: Promise<DiscoveredDrive[]> | null = null

  constructor(deps: SystemMetricsDeps = {}) {
    this.cpusFn = deps.cpus ?? (() => os.cpus())
    this.totalmemFn = deps.totalmem ?? (() => os.totalmem())
    this.freememFn = deps.freemem ?? (() => os.freemem())
    this.platform = deps.platform ?? process.platform
    this.nowFn = deps.now ?? (() => Date.now())
    this.sleepFn = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.discoverDrivesFn =
      deps.discoverDrives ??
      (async () =>
        this.platform === 'win32' ? discoverWindowsFixedDrives() : [{ mount: '/', label: '' }])
    this.statDriveFn = deps.statDrive ?? ((path) => statfs(path))
  }

  private async readCpu(): Promise<{ usagePercent: number; cores: number }> {
    const now = this.nowFn()
    let cpus = this.cpusFn()
    const cores = cpus.length

    if (!this.lastCpuSample) {
      const first = summarizeCpuTimes(cpus)
      await this.sleepFn(INITIAL_CPU_SAMPLE_MS)
      cpus = this.cpusFn()
      const second = summarizeCpuTimes(cpus)
      const deltaTotal = second.total - first.total
      const deltaIdle = second.idle - first.idle
      this.lastCpuSample = second
      this.lastCpuSampleAt = this.nowFn()
      this.lastCpuUsagePercent =
        deltaTotal > 0 ? clampPercent(((deltaTotal - deltaIdle) / deltaTotal) * 100) : 0
      return { usagePercent: this.lastCpuUsagePercent, cores: cpus.length || cores }
    }

    if (now - this.lastCpuSampleAt < MIN_CPU_DELTA_INTERVAL_MS) {
      return { usagePercent: this.lastCpuUsagePercent, cores }
    }

    const current = summarizeCpuTimes(cpus)
    const deltaTotal = current.total - this.lastCpuSample.total
    const deltaIdle = current.idle - this.lastCpuSample.idle
    this.lastCpuSample = current
    this.lastCpuSampleAt = now
    if (deltaTotal > 0) {
      this.lastCpuUsagePercent = clampPercent(((deltaTotal - deltaIdle) / deltaTotal) * 100)
    }
    return { usagePercent: this.lastCpuUsagePercent, cores }
  }

  private readMemory() {
    const totalBytes = Math.max(0, this.totalmemFn())
    const freeBytes = Math.max(0, Math.min(totalBytes, this.freememFn()))
    const usedBytes = Math.max(0, totalBytes - freeBytes)
    const usagePercent = totalBytes > 0 ? clampPercent((usedBytes / totalBytes) * 100) : 0
    return { usedBytes, totalBytes, freeBytes, usagePercent }
  }

  private async getDrives(): Promise<DiscoveredDrive[]> {
    const now = this.nowFn()
    if (this.cachedDrives && now - this.cachedDrivesAt < DRIVE_DISCOVERY_TTL_MS) {
      return this.cachedDrives
    }
    if (!this.pendingDriveDiscovery) {
      this.pendingDriveDiscovery = this.discoverDrivesFn()
        .then((drives) => {
          this.cachedDrives = drives
          this.cachedDrivesAt = this.nowFn()
          return drives
        })
        .catch(() => this.cachedDrives ?? [])
        .finally(() => {
          this.pendingDriveDiscovery = null
        })
    }
    return this.pendingDriveDiscovery
  }

  private async readDisks(): Promise<SystemDiskMetrics[]> {
    const drives = await this.getDrives()
    const results = await Promise.all(
      drives.map(async (drive): Promise<SystemDiskMetrics | null> => {
        const statPath =
          this.platform === 'win32' && /^[A-Z]:$/i.test(drive.mount)
            ? `${drive.mount}\\`
            : drive.mount
        try {
          const stats = await this.statDriveFn(statPath)
          const totalBytes = Math.max(0, stats.bsize * stats.blocks)
          if (totalBytes <= 0) return null
          const freeBytes = Math.max(0, Math.min(totalBytes, stats.bsize * stats.bfree))
          const usedBytes = Math.max(0, totalBytes - freeBytes)
          const usagePercent = clampPercent((usedBytes / totalBytes) * 100)
          return {
            mount: drive.mount,
            label: drive.label,
            usedBytes,
            totalBytes,
            freeBytes,
            usagePercent,
          }
        } catch {
          return null
        }
      }),
    )
    return results.filter((item): item is SystemDiskMetrics => item !== null)
  }

  async read(): Promise<SystemMetrics> {
    const [cpu, disks] = await Promise.all([this.readCpu(), this.readDisks()])
    const memory = this.readMemory()
    return {
      cpu,
      memory,
      disks,
      collectedAt: new Date(this.nowFn()).toISOString(),
    }
  }
}
