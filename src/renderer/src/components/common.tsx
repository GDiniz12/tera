import type { ReactNode } from 'react'
import { FolderOpen, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { providerIcon, providerLabel } from '../lib/providers'
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from '@/components/ui/empty'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/ui/select'
import type { Provider, Run } from '../../../shared/types'
export const reportError = (error: unknown) =>
  toast.error(
    error instanceof Error
      ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
      : String(error),
  )
export function Blank({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children?: ReactNode
}) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderOpen />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  )
}
export function Choice({
  value,
  onChange,
  options,
  label,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string; disabled?: boolean }[]
  label: string
  disabled?: boolean
}) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
export const activeRun = (run: Run) => ['starting', 'running', 'waiting'].includes(run.status)
export const runLabels: Record<Run['status'], string> = {
  starting: 'Iniciando',
  running: 'Em execução',
  waiting: 'Aguardando você',
  completed: 'Concluída',
  failed: 'Falhou',
  cancelled: 'Cancelada',
  interrupted: 'Interrompida',
}
export function RunBadge({ run }: { run: Run }) {
  return (
    <Badge
      variant={run.status === 'failed' ? 'destructive' : activeRun(run) ? 'secondary' : 'outline'}
    >
      {activeRun(run) && (
        <LoaderCircle
          data-icon="inline-start"
          className={run.status === 'waiting' ? '' : 'animate-spin'}
        />
      )}
      {runLabels[run.status]}
    </Badge>
  )
}
export function ProviderLogo({
  provider,
  side = 'top',
  focusable = false,
  className,
}: {
  provider: Provider
  side?: 'top' | 'right' | 'bottom' | 'left'
  focusable?: boolean
  className?: string
}) {
  const label = providerLabel(provider)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn('inline-flex shrink-0 items-center justify-center', className)}
          tabIndex={focusable ? 0 : undefined}
          aria-label={label}
        >
          <img src={providerIcon(provider)} alt="" className="size-4 shrink-0" />
        </span>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  )
}
