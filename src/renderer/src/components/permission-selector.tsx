import { useState } from 'react'
import { Check, ChevronDown, Shield, ShieldOff } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PERMISSION_LEVELS, permissionLevelMeta } from '../../../shared/permissions'
import type { Autonomy } from '../../../shared/types'

export function PermissionSelector({
  value,
  onChange,
  disabled,
  size = 'default',
  className,
  label = 'Nível de permissão',
}: {
  value: Autonomy
  onChange: (value: Autonomy) => void
  disabled?: boolean
  size?: 'sm' | 'default'
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const current = permissionLevelMeta(value)
  const TriggerIcon = value === 'autonomous' ? ShieldOff : Shield

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size === 'sm' ? 'sm' : 'default'}
          aria-label={label}
          disabled={disabled}
          className={cn('justify-between gap-1.5 font-normal', className)}
        >
          <TriggerIcon data-icon="inline-start" />
          <span className="truncate">{current.label}</span>
          <ChevronDown data-icon="inline-end" className="opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1.5">
        <div className="flex flex-col gap-1">
          {PERMISSION_LEVELS.map((level) => {
            const isSelected = level.value === value
            const Icon = level.value === 'autonomous' ? ShieldOff : Shield
            return (
              <Button
                key={level.value}
                type="button"
                variant={isSelected ? 'secondary' : 'ghost'}
                size="sm"
                className="h-auto w-full items-start justify-between gap-2 px-2.5 py-2 text-left font-normal"
                onClick={() => {
                  onChange(level.value)
                  setOpen(false)
                }}
              >
                <span className="flex min-w-0 items-start gap-2">
                  <Icon className="mt-0.5 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium text-foreground">{level.label}</span>
                    <span className="whitespace-normal text-[11px] leading-snug text-muted-foreground">
                      {level.description}
                    </span>
                  </span>
                </span>
                {isSelected && <Check className="mt-0.5 shrink-0" />}
              </Button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
