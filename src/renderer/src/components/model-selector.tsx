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
  defaultModelSelection,
  effortLabel,
  findGroupedSelection,
  groupProviderModels,
  isProviderSelectable,
  isValidModelSelection,
  selectableModelsForProvider,
  type ModelSelection,
} from '../lib/model-catalog'
import { PROVIDER_ORDER, providerIcon, providerLabel } from '../lib/providers'
import type { ModelOption, Provider, ProviderInfo } from '../../../shared/types'

export { defaultModelSelection, isValidModelSelection, type ModelSelection }

function ProviderMark({ provider }: { provider: Provider }) {
  return <img src={providerIcon(provider)} alt="" className="size-3.5 shrink-0" />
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
          : selectableModelsForProvider(info)
      const isConnected = Boolean(info?.available && info?.connected)
      const isStoppedLocal =
        provider === 'local' && !isConnected && info?.local?.status === 'installed-stopped'
      const isEnabled = scopedProvider
        ? scopedProvider === provider
        : isProviderSelectable(info)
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
        stoppedLocal: isStoppedLocal,
        groups,
      }
    })
  }, [providers, scopedProvider, extraModels, value])

  const visibleProviderEntries = useMemo(
    () => providerEntries.filter((entry) => entry.enabled),
    [providerEntries],
  )

  const defaultViewingProvider: Provider | undefined =
    visibleProviderEntries.find((entry) => entry.provider === value?.provider)?.provider ??
    visibleProviderEntries.find((entry) => entry.provider === scopedProvider)?.provider ??
    visibleProviderEntries[0]?.provider

  const [viewingProvider, setViewingProvider] = useState<Provider | undefined>(
    defaultViewingProvider,
  )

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
    visibleProviderEntries.find((entry) => entry.provider === viewingProvider) ??
    visibleProviderEntries[0]
  const viewingSelectionMatch =
    viewingEntry && value?.provider === viewingEntry.provider && activeMatch ? activeMatch : null

  const hasEnabledProvider = visibleProviderEntries.length > 0

  const triggerModelName = activeMatch
    ? activeMatch.group.name
    : value?.model || (hasEnabledProvider ? 'Selecione um modelo' : 'Nenhum modelo conectado')
  const triggerEffort = activeMatch?.effort

  function handleSelectModel(provider: Provider, group: (typeof providerEntries)[number]['groups'][number]) {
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
    if (!viewingEntry || !viewingSelectionMatch) return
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
        {viewingEntry && (
          <div className="flex min-h-52">
            {visibleProviderEntries.length > 1 && (
              <div className="flex w-12 shrink-0 flex-col items-center gap-1 border-r bg-muted/30 p-1.5">
                {visibleProviderEntries.map((entry) => {
                  const isViewing = viewingEntry.provider === entry.provider
                  return (
                    <Tooltip key={entry.provider}>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant={isViewing ? 'secondary' : 'ghost'}
                          size="icon-sm"
                          aria-label={entry.label}
                          aria-pressed={isViewing}
                          onClick={() => setViewingProvider(entry.provider)}
                        >
                          <ProviderMark provider={entry.provider} />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="left">{entry.label}</TooltipContent>
                    </Tooltip>
                  )
                })}
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b px-3 py-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <ProviderMark provider={viewingEntry.provider} />
                  {viewingEntry.label}
                </span>
                {viewingEntry.stoppedLocal && (
                  <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                    Servidor parado
                  </Badge>
                )}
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
        )}
      </PopoverContent>
    </Popover>
  )
}
