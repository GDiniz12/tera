import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Separator } from '@/components/ui/separator'
import type { Provider, ProviderQuota, QuotaWindow } from '../../../shared/types'

function resetLabel(window: QuotaWindow, now: number) {
  if (!window.resetsAt) return 'Renovação não informada'
  const minutes = Math.ceil((Date.parse(window.resetsAt) - now) / 60000)
  if (minutes <= 0) return 'Aguardando confirmação da renovação'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  return `Renova em ${days ? `${days}d ` : ''}${hours ? `${hours}h ` : ''}${minutes % 60}min`
}

export function ProviderQuotaIndicator({
  provider,
  connected,
  revision,
  refreshSeconds = 60,
}: {
  provider: Provider
  connected: boolean
  revision: string
  refreshSeconds?: number
}) {
  const [quota, setQuota] = useState<ProviderQuota>()
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let disposed = false
    let pending = false
    setQuota(undefined)
    async function refresh() {
      if (pending || !connected || document.hidden) return
      pending = true
      try {
        const result = await window.tera.call('providerQuota', { provider })
        if (!disposed) {
          setQuota(result)
          setNow(Date.now())
        }
      } catch {
        if (!disposed)
          setQuota({ status: 'unavailable', windows: [], checkedAt: new Date().toISOString() })
      } finally {
        pending = false
      }
    }
    void refresh()
    const intervalMs = Math.max(15, refreshSeconds) * 1000
    const timer = window.setInterval(() => void refresh(), intervalMs)
    const focus = () => void refresh()
    window.addEventListener('focus', focus)
    document.addEventListener('visibilitychange', focus)
    return () => {
      disposed = true
      clearInterval(timer)
      window.removeEventListener('focus', focus)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [provider, connected, revision, refreshSeconds])
  useEffect(() => {
    if (!open) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [open])
  const name = provider === 'codex' ? 'ChatGPT / Codex' : 'Antigravity'
  const windows = quota?.windows ?? []
  // One ring per period, using the lowest remaining quota across model groups.
  const periods = Array.from(new Set(windows.map((w) => w.minutes ?? w.label)))
    .map((period) =>
      windows
        .filter((w) => (w.minutes ?? w.label) === period)
        .reduce((lowest, w) => (w.remainingPercent < lowest.remainingPercent ? w : lowest)),
    )
    .sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity))
  const summary = periods
    .map((w) => `${w.label}: ${Math.round(w.remainingPercent)}% restante`)
    .join('; ')
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={150}>
      <HoverCardTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={`Limites de ${name}. ${summary || 'Sem dados de cota'}`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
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
              {(periods.length ? periods : [null]).map((window, index) => {
                const radius = 18 - index * (8 / Math.max(1, periods.length - 1))
                const expired = window?.resetsAt && Date.parse(window.resetsAt) <= now
                return (
                  <g key={window?.id ?? 'unknown'}>
                    <circle
                      cx="20"
                      cy="20"
                      r={radius}
                      fill="none"
                      stroke="var(--border)"
                      strokeWidth="2.5"
                    />
                    {window && !expired && (
                      <circle
                        cx="20"
                        cy="20"
                        r={radius}
                        fill="none"
                        stroke="var(--quota-available)"
                        strokeWidth="2.5"
                        pathLength="100"
                        strokeDasharray={`${window.remainingPercent} 100`}
                      />
                    )}
                  </g>
                )
              })}
            </svg>
            <img
              src={provider === 'codex' ? './providers/openai.svg' : './providers/antigravity.svg'}
              alt=""
              className="size-4"
            />
          </span>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent side="right" align="end" className="w-80 max-h-[70vh] overflow-auto">
        <div className="flex flex-col gap-3">
          <p className="font-medium">Limites · {name}</p>
          {!connected ? (
            <p>Conecte o provedor nas configurações.</p>
          ) : !quota ? (
            <p>Consultando limites…</p>
          ) : quota.status === 'unavailable' ? (
            <p className="text-muted-foreground">
              Limites indisponíveis. Verifique a conexão, a conta e a versão da ferramenta. Nenhum
              saldo foi estimado.
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Do círculo externo para o interno: {periods.map((w) => w.label).join(', ')}. Verde
                indica saldo disponível; cinza, consumo. Quando há vários grupos, cada círculo
                mostra o menor saldo do período.
              </p>
              {[...windows]
                .sort(
                  (a, b) =>
                    a.group.localeCompare(b.group) ||
                    (a.minutes ?? Infinity) - (b.minutes ?? Infinity),
                )
                .map((window) => (
                  <div key={window.id} className="flex flex-col gap-1">
                    <Separator />
                    <p className="text-xs text-muted-foreground">{window.group}</p>
                    <div className="flex justify-between gap-2">
                      <span>{window.label}</span>
                      <strong>{Math.round(window.remainingPercent)}% restante</strong>
                    </div>
                    <p className="text-xs text-muted-foreground">{resetLabel(window, now)}</p>
                    {window.resetsAt && (
                      <p className="text-xs text-muted-foreground">
                        {new Date(window.resetsAt).toLocaleString('pt-BR')}
                      </p>
                    )}
                  </div>
                ))}
            </>
          )}
          {quota && (
            <p className="text-xs text-muted-foreground">
              Consulta: {new Date(quota.checkedAt).toLocaleTimeString('pt-BR')} · Atualização a cada
              minuto
            </p>
          )}
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
