import type { Provider, ProviderQuota, QuotaWindow } from '../../shared/types'
import { client } from './auth'
import { inspectCommand, resolveCommand } from './process'

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
function date(value: unknown): string | null {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null
}
export function windowLabel(minutes: number | null): string {
  if (minutes === 10080) return 'Semanal'
  if (minutes === null) return 'Período não informado'
  return minutes % 60 === 0 ? `${minutes / 60} horas` : `${minutes} minutos`
}
export function parseCodexQuota(value: unknown): QuotaWindow[] {
  const root = object(value)
  const buckets = Object.entries(object(root.rateLimitsByLimitId))
  if (!buckets.length && root.rateLimits) buckets.push(['codex', root.rateLimits])
  return buckets.flatMap(([id, raw]) => {
    const bucket = object(raw)
    return ['primary', 'secondary'].flatMap((key) => {
      const window = object(bucket[key])
      if (!finite(window.usedPercent) || window.usedPercent < 0 || window.usedPercent > 100)
        return []
      const minutes =
        finite(window.windowDurationMins) && window.windowDurationMins > 0
          ? window.windowDurationMins
          : null
      const reset = finite(window.resetsAt) ? window.resetsAt * 1000 : NaN
      return [
        {
          id: `${id}:${key}`,
          group: typeof bucket.limitName === 'string' ? bucket.limitName : id,
          label: windowLabel(minutes),
          minutes,
          remainingPercent: 100 - window.usedPercent,
          resetsAt:
            Number.isFinite(reset) && Math.abs(reset) <= 8.64e15
              ? new Date(reset).toISOString()
              : null,
        },
      ]
    })
  })
}
export function parseAntigravityQuota(value: unknown): QuotaWindow[] {
  const groups = object(object(object(value).command).data).groups
  if (!Array.isArray(groups)) return []
  return groups.flatMap((raw) => {
    const group = object(raw)
    if (typeof group.name !== 'string' || !Array.isArray(group.buckets)) return []
    return group.buckets.flatMap((rawBucket) => {
      const bucket = object(rawBucket)
      if (
        typeof bucket.id !== 'string' ||
        !finite(bucket.remaining_fraction) ||
        bucket.remaining_fraction < 0 ||
        bucket.remaining_fraction > 1
      )
        return []
      const minutes = bucket.window === 'weekly' ? 10080 : bucket.window === '5h' ? 300 : null
      return [
        {
          id: `${group.name}:${bucket.id}`,
          group: group.name as string,
          label:
            minutes === null && typeof bucket.name === 'string'
              ? bucket.name
              : windowLabel(minutes),
          minutes,
          remainingPercent: bucket.remaining_fraction * 100,
          resetsAt: date(bucket.reset_time),
        },
      ]
    })
  })
}

// Memory-only, bounded per provider. Deduplicate overlapping renderer requests.
const cache = new Map<
  Provider,
  { configured: string; expires: number; result: Promise<ProviderQuota> }
>()
export function readProviderQuota(provider: Provider, configured: string): Promise<ProviderQuota> {
  if (provider !== 'codex' && provider !== 'antigravity') {
    return Promise.resolve({
      windows: [],
      checkedAt: new Date().toISOString(),
      status: 'unavailable',
    })
  }
  const previous = cache.get(provider)
  if (previous?.configured === configured && previous.expires > Date.now()) return previous.result
  const result = (async (): Promise<ProviderQuota> => {
    try {
      let windows: QuotaWindow[]
      if (provider === 'codex') {
        const rpc = await client(provider, configured)
        try {
          windows = parseCodexQuota(await rpc.request('account/rateLimits/read', {}, 15000))
        } finally {
          rpc.close()
        }
      } else {
        const command = await resolveCommand(provider, configured)
        windows = parseAntigravityQuota(
          JSON.parse(await inspectCommand(command, ['usage', '--json'])),
        )
      }
      return {
        windows,
        checkedAt: new Date().toISOString(),
        status: windows.length ? 'available' : 'unavailable',
      }
    } catch {
      return { windows: [], checkedAt: new Date().toISOString(), status: 'unavailable' }
    }
  })()
  cache.set(provider, { configured, expires: Date.now() + 30000, result })
  return result
}
