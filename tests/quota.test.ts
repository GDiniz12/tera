import { describe, expect, it, vi } from 'vitest'
import { resolve } from 'node:path'
vi.mock('electron', () => ({ app: { getPath: () => '.' }, shell: {} }))
import {
  parseAntigravityQuota,
  parseCodexQuota,
  readProviderQuota,
} from '../src/main/providers/quota'
import { schemas } from '../src/shared/validation'

describe('provider quota protocols', () => {
  for (const provider of ['codex', 'antigravity'] as const) {
    it(`${provider}: reads quotas through a controlled CLI and deduplicates requests`, async () => {
      const configured = resolve('tests/fixtures/cli.mjs')
      const first = readProviderQuota(provider, configured)
      expect(readProviderQuota(provider, configured)).toBe(first)
      const result = await first
      expect(result.status).toBe('available')
      expect(result.windows.map((w) => w.remainingPercent)).toEqual([75, 25])
      expect((await readProviderQuota(provider, resolve('missing-provider.exe'))).status).toBe(
        'unavailable',
      )
    })
  }
  it('converts Codex usage to remaining balance and preserves actual periods', () => {
    const windows = parseCodexQuota({
      rateLimits: {
        primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1800000000 },
        secondary: { usedPercent: 100, windowDurationMins: 10080 },
      },
    })
    expect(windows.map((w) => [w.label, w.remainingPercent])).toEqual([
      ['5 horas', 75],
      ['Semanal', 0],
    ])
    expect(windows[0].resetsAt).toBe(new Date(1800000000000).toISOString())
    expect(windows[1].resetsAt).toBeNull()
  })
  it('does not duplicate the fallback bucket or invent a second period', () => {
    const bucket = { primary: { usedPercent: 0, windowDurationMins: 15 }, secondary: null }
    expect(
      parseCodexQuota({ rateLimits: bucket, rateLimitsByLimitId: { codex: bucket } }),
    ).toHaveLength(1)
    expect(parseCodexQuota({ rateLimits: bucket })[0].label).toBe('15 minutos')
  })
  it('reads Antigravity structured groups without relying on display text', () => {
    const windows = parseAntigravityQuota({
      command: {
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                {
                  id: 'weekly',
                  window: 'weekly',
                  remaining_fraction: 0.25,
                  reset_time: '2026-12-29T18:01:29Z',
                },
                { id: '5h', window: '5h', remaining_fraction: 1 },
              ],
            },
          ],
        },
      },
    })
    expect(windows.map((w) => [w.minutes, w.remainingPercent])).toEqual([
      [10080, 25],
      [300, 100],
    ])
    expect(windows[1].resetsAt).toBeNull()
  })
  it('rejects malformed quotas instead of displaying full or empty credit', () => {
    expect(
      parseCodexQuota({
        rateLimits: { primary: { usedPercent: '25' }, secondary: { usedPercent: -1 } },
      }),
    ).toEqual([])
    expect(parseAntigravityQuota({ response: '100% remaining' })).toEqual([])
    expect(parseCodexQuota(null)).toEqual([])
    expect(parseAntigravityQuota(null)).toEqual([])
  })
  it('validates provider requests at the IPC boundary', () => {
    expect(schemas.providerQuota.safeParse({ provider: 'codex' }).success).toBe(true)
    expect(schemas.providerQuota.safeParse({ provider: '../other' }).success).toBe(false)
  })
})
