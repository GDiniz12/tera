import { useMemo, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import {
  buildCronFromPreset,
  describeCron,
  isValidCron,
  nextCronDates,
} from '../../../shared/cron'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

type ScheduleMode = 'interval' | 'daily' | 'weekly' | 'cron'

const WEEKDAYS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Seg' },
  { value: 2, label: 'Ter' },
  { value: 3, label: 'Qua' },
  { value: 4, label: 'Qui' },
  { value: 5, label: 'Sex' },
  { value: 6, label: 'Sáb' },
]

function detectInitialMode(cron: string): {
  mode: ScheduleMode
  intervalEvery: number
  intervalUnit: 'minutes' | 'hours'
  hour: number
  minute: number
  days: number[]
} {
  const parts = cron.trim().split(/\s+/)
  if (parts.length === 5) {
    const [min, hr, dom, mon, dow] = parts as [string, string, string, string, string]
    if (dom === '*' && mon === '*' && dow === '*') {
      if (min === '*' && hr === '*') {
        return { mode: 'interval', intervalEvery: 1, intervalUnit: 'minutes', hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }
      }
      const minStep = /^\*\/(\d+)$/.exec(min)
      if (minStep && hr === '*') {
        return { mode: 'interval', intervalEvery: Number(minStep[1]), intervalUnit: 'minutes', hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }
      }
      if (min === '0' && hr === '*') {
        return { mode: 'interval', intervalEvery: 1, intervalUnit: 'hours', hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }
      }
      const hrStep = /^\*\/(\d+)$/.exec(hr)
      if (min === '0' && hrStep) {
        return { mode: 'interval', intervalEvery: Number(hrStep[1]), intervalUnit: 'hours', hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }
      }
      if (/^\d+$/.test(min) && /^\d+$/.test(hr)) {
        return { mode: 'daily', intervalEvery: 30, intervalUnit: 'minutes', hour: Number(hr), minute: Number(min), days: [1, 2, 3, 4, 5] }
      }
    }
    if (dom === '*' && mon === '*' && /^\d+$/.test(min) && /^\d+$/.test(hr) && /^[0-6,]+$/.test(dow)) {
      const days = dow.split(',').map(Number)
      return { mode: 'weekly', intervalEvery: 30, intervalUnit: 'minutes', hour: Number(hr), minute: Number(min), days }
    }
    if (dom === '*' && mon === '*' && /^\d+$/.test(min) && /^\d+$/.test(hr) && dow === '1-5') {
      return { mode: 'weekly', intervalEvery: 30, intervalUnit: 'minutes', hour: Number(hr), minute: Number(min), days: [1, 2, 3, 4, 5] }
    }
  }
  return { mode: 'cron', intervalEvery: 30, intervalUnit: 'minutes', hour: 9, minute: 0, days: [1, 2, 3, 4, 5] }
}

function formatLocalDate(date: Date): string {
  return date.toLocaleString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function BotScheduleEditor({
  value,
  onChange,
}: {
  value: string
  onChange: (cron: string) => void
}) {
  const initial = useMemo(() => detectInitialMode(value), [])
  const [mode, setMode] = useState<ScheduleMode>(initial.mode)
  const [intervalEvery, setIntervalEvery] = useState(initial.intervalEvery)
  const [intervalUnit, setIntervalUnit] = useState<'minutes' | 'hours'>(initial.intervalUnit)
  const [hour, setHour] = useState(initial.hour)
  const [minute, setMinute] = useState(initial.minute)
  const [days, setDays] = useState<number[]>(initial.days)

  const valid = useMemo(() => isValidCron(value), [value])
  const preview = useMemo(() => (valid ? nextCronDates(value, 3) : []), [value, valid])
  const summary = useMemo(() => describeCron(value), [value])

  function applyMode(nextMode: ScheduleMode) {
    setMode(nextMode)
    if (nextMode === 'interval') {
      onChange(buildCronFromPreset({ kind: 'interval', every: intervalEvery, unit: intervalUnit }))
    } else if (nextMode === 'daily') {
      onChange(buildCronFromPreset({ kind: 'daily', hour, minute }))
    } else if (nextMode === 'weekly') {
      onChange(buildCronFromPreset({ kind: 'weekly', days: days.length ? days : [1, 2, 3, 4, 5], hour, minute }))
    }
  }

  function updateInterval(nextEvery: number, nextUnit: 'minutes' | 'hours') {
    const clamped = nextUnit === 'minutes'
      ? Math.max(1, Math.min(59, Number.isFinite(nextEvery) ? nextEvery : 1))
      : Math.max(1, Math.min(23, Number.isFinite(nextEvery) ? nextEvery : 1))
    setIntervalEvery(clamped)
    setIntervalUnit(nextUnit)
    onChange(buildCronFromPreset({ kind: 'interval', every: clamped, unit: nextUnit }))
  }

  function updateTime(timeValue: string, targetMode: 'daily' | 'weekly') {
    const [hStr, mStr] = timeValue.split(':')
    const nextHour = Math.max(0, Math.min(23, Number(hStr) || 0))
    const nextMinute = Math.max(0, Math.min(59, Number(mStr) || 0))
    setHour(nextHour)
    setMinute(nextMinute)
    if (targetMode === 'daily') {
      onChange(buildCronFromPreset({ kind: 'daily', hour: nextHour, minute: nextMinute }))
    } else {
      onChange(buildCronFromPreset({ kind: 'weekly', days, hour: nextHour, minute: nextMinute }))
    }
  }

  function toggleDay(day: number) {
    const nextDays = days.includes(day) ? days.filter((d) => d !== day) : [...days, day]
    const safeDays = nextDays.length > 0 ? nextDays : [day]
    setDays(safeDays)
    onChange(buildCronFromPreset({ kind: 'weekly', days: safeDays, hour, minute }))
  }

  const timeString = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <Tabs value={mode} onValueChange={(v) => applyMode(v as ScheduleMode)}>
        <TabsList className="h-8">
          <TabsTrigger value="interval" className="text-xs">
            Intervalo
          </TabsTrigger>
          <TabsTrigger value="daily" className="text-xs">
            Diário
          </TabsTrigger>
          <TabsTrigger value="weekly" className="text-xs">
            Semanal
          </TabsTrigger>
          <TabsTrigger value="cron" className="text-xs">
            Avançado (Cron)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="interval" className="mt-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">A cada</span>
            <Input
              type="number"
              min={1}
              max={intervalUnit === 'minutes' ? 59 : 23}
              value={intervalEvery}
              onChange={(e) => updateInterval(Number(e.target.value), intervalUnit)}
              className="w-20"
            />
            <Select
              value={intervalUnit}
              onValueChange={(v) => updateInterval(intervalEvery, v as 'minutes' | 'hours')}
            >
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="minutes">Minutos</SelectItem>
                  <SelectItem value="hours">Horas</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </TabsContent>

        <TabsContent value="daily" className="mt-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Todos os dias às</span>
            <Input
              type="time"
              value={timeString}
              onChange={(e) => updateTime(e.target.value, 'daily')}
              className="w-32"
            />
          </div>
        </TabsContent>

        <TabsContent value="weekly" className="mt-3">
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day) => {
                const selected = days.includes(day.value)
                return (
                  <Button
                    key={day.value}
                    type="button"
                    size="xs"
                    variant={selected ? 'default' : 'outline'}
                    onClick={() => toggleDay(day.value)}
                  >
                    {day.label}
                  </Button>
                )
              })}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Horário</span>
              <Input
                type="time"
                value={timeString}
                onChange={(e) => updateTime(e.target.value, 'weekly')}
                className="w-32"
              />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="cron" className="mt-3">
          <Field data-invalid={!valid || undefined}>
            <FieldLabel>Expressão cron (5 campos)</FieldLabel>
            <Input
              value={value}
              onChange={(e) => onChange(e.target.value)}
              placeholder="0 9 * * 1-5"
              aria-invalid={!valid || undefined}
              className="font-mono text-xs"
            />
            <FieldDescription>
              Formato: minuto hora dia-do-mês mês dia-da-semana (fuso horário local).
            </FieldDescription>
          </Field>
        </TabsContent>
      </Tabs>

      <div className="flex flex-col gap-1.5 border-t pt-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-medium">
            <CalendarClock className="size-3.5 text-muted-foreground" />
            {summary}
          </span>
          <Badge variant={valid ? 'secondary' : 'destructive'} className="font-mono text-[10px]">
            {value.trim() || 'vazio'}
          </Badge>
        </div>
        {valid && preview.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            <span>Próximos:</span>
            {preview.map((date) => (
              <Badge key={date.toISOString()} variant="outline" className="text-[10px] font-normal">
                {formatLocalDate(date)}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-destructive">Informe uma expressão cron válida com 5 campos.</p>
        )}
      </div>
    </div>
  )
}
