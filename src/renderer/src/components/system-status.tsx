import { useEffect, useState } from 'react'
import { Monitor } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import {
  formatStorageBytes,
  highestDiskUsagePercent,
  usageToneColor,
} from '@/lib/system-status'
import type { SystemMetrics } from '../../../shared/types'

const OPEN_REFRESH_MS = 1000
const CLOSED_REFRESH_MS = 5000

const RINGS = [
  { id: 'cpu', radius: 18 },
  { id: 'memory', radius: 14.5 },
  { id: 'disk', radius: 11 },
] as const

export function SystemStatusIndicator() {
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let disposed = false
    let pending = false

    async function refresh() {
      if (pending || document.hidden) return
      pending = true
      try {
        const result = await window.tera.call('systemMetrics', undefined)
        if (!disposed) {
          setMetrics(result)
          setUnavailable(false)
        }
      } catch {
        if (!disposed) setUnavailable(true)
      } finally {
        pending = false
      }
    }

    void refresh()
    const intervalMs = open ? OPEN_REFRESH_MS : CLOSED_REFRESH_MS
    const timer = window.setInterval(() => void refresh(), intervalMs)
    const onFocusOrVisible = () => {
      if (!document.hidden) void refresh()
    }
    window.addEventListener('focus', onFocusOrVisible)
    document.addEventListener('visibilitychange', onFocusOrVisible)
    return () => {
      disposed = true
      clearInterval(timer)
      window.removeEventListener('focus', onFocusOrVisible)
      document.removeEventListener('visibilitychange', onFocusOrVisible)
    }
  }, [open])

  const peakDiskPercent = metrics ? highestDiskUsagePercent(metrics.disks) : null
  const ringValues: readonly (number | null)[] = metrics
    ? [metrics.cpu.usagePercent, metrics.memory.usagePercent, peakDiskPercent]
    : [null, null, null]

  const summary = metrics
    ? [
        `CPU ${Math.round(metrics.cpu.usagePercent)}%`,
        `RAM ${Math.round(metrics.memory.usagePercent)}%`,
        peakDiskPercent !== null ? `Disco ${Math.round(peakDiskPercent)}%` : null,
      ]
        .filter(Boolean)
        .join(', ')
    : 'Consultando recursos do computador'

  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={150}>
      <HoverCardTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={`Status do computador. ${summary}`}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false)
          }}
        >
          <span className="relative flex size-9 items-center justify-center">
            <svg
              viewBox="0 0 40 40"
              className="absolute inset-0 size-9 -rotate-90"
              aria-hidden="true"
            >
              {RINGS.map((ring, index) => {
                const value = ringValues[index]
                return (
                  <g key={ring.id}>
                    <circle
                      cx="20"
                      cy="20"
                      r={ring.radius}
                      fill="none"
                      stroke="var(--border)"
                      strokeWidth="2.2"
                    />
                    {value !== null ? (
                      <circle
                        cx="20"
                        cy="20"
                        r={ring.radius}
                        fill="none"
                        stroke={usageToneColor(value)}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        pathLength="100"
                        strokeDasharray={`${value} 100`}
                      />
                    ) : null}
                  </g>
                )
              })}
            </svg>
            <Monitor className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </span>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent side="right" align="end" className="w-80 max-h-[70vh] overflow-auto">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <p className="font-medium">Status do computador</p>
            <p className="text-xs text-muted-foreground">
              Do círculo externo para o interno: CPU, RAM e Disco (maior uso).
            </p>
          </div>

          {!metrics && unavailable ? (
            <p className="text-sm text-muted-foreground">
              Não foi possível consultar os recursos do computador.
            </p>
          ) : !metrics ? (
            <div className="flex flex-col gap-3">
              <Separator />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-1.5 w-full" />
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-1.5 w-full" />
            </div>
          ) : (
            <>
              <Separator />
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">CPU</span>
                  <span className="text-xs text-muted-foreground">
                    {metrics.cpu.cores} {metrics.cpu.cores === 1 ? 'núcleo' : 'núcleos'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Progress
                    value={metrics.cpu.usagePercent}
                    aria-label="Uso de CPU"
                    indicatorStyle={{ backgroundColor: usageToneColor(metrics.cpu.usagePercent) }}
                  />
                  <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums">
                    {Math.round(metrics.cpu.usagePercent)}%
                  </span>
                </div>
              </div>

              <Separator />
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">Memória RAM</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatStorageBytes(metrics.memory.usedBytes)} /{' '}
                    {formatStorageBytes(metrics.memory.totalBytes)}
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Progress
                    value={metrics.memory.usagePercent}
                    aria-label="Uso de memória RAM"
                    indicatorStyle={{
                      backgroundColor: usageToneColor(metrics.memory.usagePercent),
                    }}
                  />
                  <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums">
                    {Math.round(metrics.memory.usagePercent)}%
                  </span>
                </div>
              </div>

              <Separator />
              <div className="flex flex-col gap-2">
                <span className="text-sm font-medium">Discos locais</span>
                {metrics.disks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nenhum disco local detectado.</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {metrics.disks.map((disk) => (
                      <div key={disk.mount} className="flex flex-col gap-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-xs font-medium">
                            {disk.mount}
                            {disk.label ? ` (${disk.label})` : ''}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {formatStorageBytes(disk.usedBytes)} /{' '}
                            {formatStorageBytes(disk.totalBytes)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <Progress
                            value={disk.usagePercent}
                            aria-label={`Uso do disco ${disk.mount}`}
                            indicatorStyle={{
                              backgroundColor: usageToneColor(disk.usagePercent),
                            }}
                          />
                          <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums">
                            {Math.round(disk.usagePercent)}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <p className="text-xs text-muted-foreground tabular-nums">
                Atualizado às {new Date(metrics.collectedAt).toLocaleTimeString('pt-BR')} ·
                Atualização a cada 1s
              </p>
            </>
          )}
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
