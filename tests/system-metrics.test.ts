import { describe, expect, it, vi } from 'vitest'
import type os from 'node:os'
import {
  SystemMetricsCollector,
  parseWindowsDrivesJson,
} from '../src/main/system-metrics'
import {
  formatStorageBytes,
  highestDiskUsagePercent,
  usageToneColor,
} from '../src/renderer/src/lib/system-status'
import { normalizeSettings } from '../src/shared/settings'
import { schemas } from '../src/shared/validation'

function makeCpu(user: number, sys: number, idle: number): os.CpuInfo {
  return {
    model: 'Test CPU',
    speed: 3200,
    times: { user, nice: 0, sys, idle, irq: 0 },
  }
}

describe('parseWindowsDrivesJson', () => {
  it('parses a single drive object returned by PowerShell ConvertTo-Json', () => {
    const stdout = JSON.stringify({ DeviceID: 'c:', VolumeName: 'Windows' })
    expect(parseWindowsDrivesJson(stdout)).toEqual([{ mount: 'C:', label: 'Windows' }])
  })

  it('parses, deduplicates, normalizes and sorts multiple drives', () => {
    const stdout = JSON.stringify([
      { DeviceID: 'd:\\', VolumeName: '  Dados  ' },
      { DeviceID: 'C:', VolumeName: '' },
      { DeviceID: 'c:', VolumeName: 'Duplicate' },
    ])
    expect(parseWindowsDrivesJson(stdout)).toEqual([
      { mount: 'C:', label: '' },
      { mount: 'D:', label: 'Dados' },
    ])
  })

  it('returns empty array on invalid or empty input', () => {
    expect(parseWindowsDrivesJson('')).toEqual([])
    expect(parseWindowsDrivesJson('not-json')).toEqual([])
  })
})

describe('SystemMetricsCollector', () => {
  it('calculates CPU delta on initial and subsequent reads, memory usage and multiple local disks', async () => {
    let clock = 1_000_000
    const cpuSamples = [
      [makeCpu(100, 50, 850), makeCpu(100, 50, 850)],
      [makeCpu(200, 100, 1200), makeCpu(200, 100, 1200)], // delta total 500, idle 350 => 30%
      [makeCpu(450, 200, 1350), makeCpu(450, 200, 1350)], // delta total 500, idle 150 => 70%
    ]
    let cpuCall = 0
    const sleep = vi.fn(async (ms: number) => {
      clock += ms
    })
    const discoverDrives = vi.fn(async () => [
      { mount: 'C:', label: 'Windows' },
      { mount: 'D:', label: 'Projetos' },
    ])
    const statDrive = vi.fn(async (target: string) => {
      if (target === 'C:\\') {
        return { bsize: 4096, blocks: 1000, bfree: 200, bavail: 200 } // 80% used
      }
      return { bsize: 4096, blocks: 2000, bfree: 1500, bavail: 1500 } // 25% used
    })

    const collector = new SystemMetricsCollector({
      platform: 'win32',
      now: () => clock,
      sleep,
      cpus: () => cpuSamples[Math.min(cpuCall++, cpuSamples.length - 1)],
      totalmem: () => 16 * 1024 ** 3,
      freemem: () => 4 * 1024 ** 3,
      discoverDrives,
      statDrive,
    })

    const first = await collector.read()
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(first.cpu).toEqual({ usagePercent: 30, cores: 2 })
    expect(first.memory.usagePercent).toBe(75)
    expect(first.memory.usedBytes).toBe(12 * 1024 ** 3)
    expect(first.disks).toHaveLength(2)
    expect(first.disks[0]).toMatchObject({ mount: 'C:', label: 'Windows', usagePercent: 80 })
    expect(first.disks[1]).toMatchObject({ mount: 'D:', label: 'Projetos', usagePercent: 25 })

    clock += 1000
    const second = await collector.read()
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(discoverDrives).toHaveBeenCalledTimes(1) // cached within 60s TTL
    expect(second.cpu).toEqual({ usagePercent: 70, cores: 2 })
  })

  it('skips inaccessible drives without failing the entire metrics read', async () => {
    const collector = new SystemMetricsCollector({
      platform: 'win32',
      now: () => 2_000_000,
      sleep: async () => {},
      cpus: () => [makeCpu(10, 10, 80)],
      totalmem: () => 8 * 1024 ** 3,
      freemem: () => 4 * 1024 ** 3,
      discoverDrives: async () => [
        { mount: 'C:', label: 'Sistema' },
        { mount: 'E:', label: 'Offline' },
      ],
      statDrive: async (target) => {
        if (target === 'E:\\') throw new Error('EBUSY')
        return { bsize: 4096, blocks: 100, bfree: 50, bavail: 50 }
      },
    })

    const metrics = await collector.read()
    expect(metrics.disks).toHaveLength(1)
    expect(metrics.disks[0].mount).toBe('C:')
    expect(metrics.disks[0].usagePercent).toBe(50)
  })
})

describe('system status helpers and settings contracts', () => {
  it('maps usage percentages to normal, warning and critical semantic tokens', () => {
    expect(usageToneColor(0)).toBe('var(--status-normal)')
    expect(usageToneColor(69.9)).toBe('var(--status-normal)')
    expect(usageToneColor(70)).toBe('var(--status-warning)')
    expect(usageToneColor(89.9)).toBe('var(--status-warning)')
    expect(usageToneColor(90)).toBe('var(--status-critical)')
    expect(usageToneColor(100)).toBe('var(--status-critical)')
  })

  it('picks the highest disk usage percentage across multiple drives', () => {
    expect(highestDiskUsagePercent([])).toBeNull()
    expect(
      highestDiskUsagePercent([
        { mount: 'C:', label: '', usedBytes: 1, totalBytes: 2, freeBytes: 1, usagePercent: 52.3 },
        { mount: 'D:', label: '', usedBytes: 9, totalBytes: 10, freeBytes: 1, usagePercent: 91.4 },
        { mount: 'E:', label: '', usedBytes: 3, totalBytes: 10, freeBytes: 7, usagePercent: 30.0 },
      ]),
    ).toBe(91.4)
  })

  it('formats storage bytes in pt-BR GB and TB', () => {
    expect(formatStorageBytes(0)).toBe('0,0 GB')
    expect(formatStorageBytes(16 * 1024 ** 3)).toBe('16,0 GB')
    expect(formatStorageBytes(2 * 1024 ** 4)).toBe('2,00 TB')
  })

  it('validates systemMetrics IPC schema and general.showSystemStatus setting default', () => {
    expect(schemas.systemMetrics.safeParse(undefined).success).toBe(true)
    expect(schemas.systemMetrics.safeParse({ extra: true }).success).toBe(false)

    const normalized = normalizeSettings(undefined)
    expect(normalized.general?.showSystemStatus).toBe(true)

    const disabled = normalizeSettings({ general: { showSystemStatus: false } })
    expect(disabled.general?.showSystemStatus).toBe(false)
  })
})
