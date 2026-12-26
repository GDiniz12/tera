import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from 'cn'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  effortLabel,
  findGroupedSelection,
  groupProviderModels,
} from '../lib/model-catalog'
import type { ModelOption, Provider, ProviderInfo } from '../../../shared/types'

export interface ModelSelection {
  provider: Provider
  model: string
  effort?: string
}

const PROVIDER_ORDER: Provider[] = ['antigravity', 'codex']

export function defaultModelSelection(providers: ProviderInfo[]): ModelSelection | null {
  const ordered = PROVIDER_ORDER.map((provider) =>
    providers.find((item) => item.provider === provider),
  ).filter((item): item is ProviderInfo => Boolean(item))
  const connected = ordered.find((item) => item.available && item.connected)
  if (!connected) return null
  const grouped = groupProviderModels(connected.provider, connected.models)
  const first = grouped[0]
  if (!first) return { provider: connected.provider, model: '' }
  const resolved = first.resolve(first.defaultEffort)
  return {
    provider: connected.provider,
    model: resolved.model,
    effort: resolved.effort,
  }
}

export function isValidModelSelection(
  selection: ModelSelection | null,
  providers: ProviderInfo[],
): boolean {
  if (!selection) return false
  const info = providers.find((item) => item.provider === selection.provider)
  if (!info?.available || !info.connected) return false
  if (info.models.length === 0) return selection.model === ''
  const grouped = groupProviderModels(info.provider, info.models)
  return findGroupedSelection(grouped, selection.model, selection.effort) !== null
}

function providerLabel(provider: Provider): string {
  return provider === 'codex' ? 'Codex' : 'Antigravity'
}

function ProviderMark({ provider }: { provider: Provider }) {
  return (
    <img
      src={provider === 'codex' ? '/providers/openai.svg' : '/providers/antigravity.svg'}
      alt=""
      className="size-3.5 shrink-0"
    />
  )
}

export function ModelSelector({
  providers,
  value,
  onChange,
  scopedProvider,
  extraModels,
  disabled,
  size = 'default',
  className,
  label = 'Modelo',
}: {
  providers: ProviderInfo[]
  value: ModelSelection | null
  onChange: (value: ModelSelection) => void
  scopedProvider?: Provider
  extraModels?: ModelOption[]
  disabled?: boolean
  size?: 'sm' | 'default'
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)

  const providerEntries = useMemo(() => {
    return PROVIDER_ORDER.map((provider) => {
      const info = providers.find((item) => item.provider === provider)
      const models =
        scopedProvider === provider && extraModels && extraModels.length > 0
          ? extraModels
          : (info?.models ?? [])
      const isConnected = Boolean(info?.available && info?.connected)
      const isEnabled = scopedProvider
        ? scopedProvider === provider
        : isConnected || models.length > 0
      const baseGroups = groupProviderModels(provider, models)
      const hasRawValue =
        value?.provider === provider &&
        Boolean(value.model) &&
        findGroupedSelection(baseGroups, value.model, value.effort) === null
      const groups =
        hasRawValue && value
          ? [
              ...baseGroups,
              ...groupProviderModels(provider, [{ id: value.model, name: value.model }]),
            ]
          : baseGroups
      return {
        provider,
        label: providerLabel(provider),
        enabled: isEnabled,
        connected: isConnected,
        groups,
      }
    })
  }, [providers, scopedProvider, extraModels, value])

  const defaultViewingProvider: Provider =
    value?.provider ??
    scopedProvider ??
    providerEntries.find((entry) => entry.enabled)?.provider ??
    'antigravity'

  const [viewingProvider, setViewingProvider] = useState<Provider>(defaultViewingProvider)

  useEffect(() => {
    if (open) {
      setViewingProvider(defaultViewingProvider)
    }
  }, [open, defaultViewingProvider])

  const activeEntry =
    providerEntries.find((entry) => entry.provider === value?.provider) ?? null
  const activeMatch =
    value && activeEntry
      ? findGroupedSelection(activeEntry.groups, value.model, value.effort)
      : null

  const viewingEntry =
    providerEntries.find((entry) => entry.provider === viewingProvider) ?? providerEntries[0]
  const viewingSelectionMatch =
    value?.provider === viewingEntry.provider && activeMatch ? activeMatch : null

  const hasEnabledProvider = providerEntries.some((entry) => entry.enabled)

  const triggerModelName = activeMatch
    ? activeMatch.group.name
    : value?.model || (hasEnabledProvider ? 'Selecione um modelo' : 'Nenhum modelo conectado')
  const triggerEffort = activeMatch?.effort

  function handleSelectModel(provider: Provider, group: (typeof viewingEntry.groups)[number]) {
    const preferredEffort =
      value?.provider === provider ? activeMatch?.effort : value?.effort
    const resolved = group.resolve(preferredEffort)
    onChange({
      provider,
      model: resolved.model,
      effort: resolved.effort,
    })
  }

  function handleSelectEffort(effort: string) {
    if (!viewingSelectionMatch) return
    const resolved = viewingSelectionMatch.group.resolve(effort)
    onChange({
      provider: viewingEntry.provider,
      model: resolved.model,
      effort: resolved.effort,
    })
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size === 'sm' ? 'sm' : 'default'}
          aria-label={label}
          disabled={disabled || !hasEnabledProvider}
          className={cn(
            'min-w-44 max-w-72 justify-between gap-2 font-normal',
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {value && <ProviderMark provider={value.provider} />}
            <span className="truncate">{triggerModelName}</span>
            {triggerEffort && (
              <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px] font-medium">
                {effortLabel(triggerEffort)}
              </Badge>
            )}
          </span>
          <ChevronDown data-icon="inline-end" className="shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-84 gap-0 overflow-hidden p-0">
        <div className="flex min-h-52">
          <div className="flex w-12 shrink-0 flex-col items-center gap-1 border-r bg-muted/30 p-1.5">
            {providerEntries.map((entry) => {
              const isViewing = viewingEntry.provider === entry.provider
              const tooltipText = !entry.enabled
                ? scopedProvider && scopedProvider !== entry.provider
                  ? `${entry.label} (sessão vinculada a ${providerLabel(scopedProvider)})`
                  : `${entry.label} (desconectado)`
                : entry.label
              return (
                <Tooltip key={entry.provider}>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        type="button"
                        variant={isViewing ? 'secondary' : 'ghost'}
                        size="icon-sm"
                        disabled={!entry.enabled}
                        aria-label={entry.label}
                        aria-pressed={isViewing}
                        onClick={() => setViewingProvider(entry.provider)}
                      >
                        <ProviderMark provider={entry.provider} />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="left">{tooltipText}</TooltipContent>
                </Tooltip>
              )
            })}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ProviderMark provider={viewingEntry.provider} />
                {viewingEntry.label}
              </span>
            </div>
            <ScrollArea className="max-h-56">
              <div className="flex flex-col gap-0.5 p-1.5">
                {viewingEntry.groups.map((group) => {
                  const isSelected = viewingSelectionMatch?.group.key === group.key
                  return (
                    <Button
                      key={group.key}
                      type="button"
                      variant={isSelected ? 'secondary' : 'ghost'}
                      size="sm"
                      className="w-full justify-between px-2.5 font-normal"
                      onClick={() => handleSelectModel(viewingEntry.provider, group)}
                    >
                      <span className="truncate">{group.name}</span>
                      {isSelected && <Check data-icon="inline-end" className="shrink-0" />}
                    </Button>
                  )
                })}
              </div>
            </ScrollArea>
            {viewingSelectionMatch && viewingSelectionMatch.group.efforts.length > 0 && (
              <>
                <Separator />
                <div className="flex flex-col gap-1.5 px-3 py-2.5">
                  <span className="text-[11px] font-medium text-muted-foreground">Esforço</span>
                  <Tabs
                    value={viewingSelectionMatch.effort ?? viewingSelectionMatch.group.defaultEffort}
                    onValueChange={handleSelectEffort}
                  >
                    <TabsList className="h-7 w-full">
                      {viewingSelectionMatch.group.efforts.map((effort) => (
                        <TabsTrigger
                          key={effort}
                          value={effort}
                          className="px-1.5 text-xs"
                        >
                          {effortLabel(effort)}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>
              </>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
