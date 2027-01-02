import type { SystemDiskMetrics } from '../../../shared/types'

const BYTES_PER_GB = 1024 ** 3
const BYTES_PER_TB = 1024 ** 4

const gbFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

const tbFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0,0 GB'
  if (bytes >= BYTES_PER_TB) {
    return `${tbFormatter.format(bytes / BYTES_PER_TB)} TB`
  }
  return `${gbFormatter.format(bytes / BYTES_PER_GB)} GB`
}

export function usageToneColor(percent: number): string {
  if (percent >= 90) return 'var(--status-critical)'
  if (percent >= 70) return 'var(--status-warning)'
  return 'var(--status-normal)'
}

export function highestDiskUsagePercent(disks: readonly SystemDiskMetrics[]): number | null {
  if (disks.length === 0) return null
  let highest = disks[0].usagePercent
  for (let i = 1; i < disks.length; i += 1) {
    if (disks[i].usagePercent > highest) highest = disks[i].usagePercent
  }
  return highest
}
