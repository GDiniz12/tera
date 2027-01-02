export interface ParsedCron {
  minutes: Set<number>
  hours: Set<number>
  daysOfMonth: Set<number>
  months: Set<number>
  daysOfWeek: Set<number>
  dayOfMonthWildcard: boolean
  dayOfWeekWildcard: boolean
}

export type CronPreset =
  | { kind: 'interval'; every: number; unit: 'minutes' | 'hours' }
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekly'; days: number[]; hour: number; minute: number }

function parseField(
  raw: string,
  min: number,
  max: number,
  label: string,
  normalizeValue?: (v: number) => number,
): { values: Set<number>; wildcard: boolean } {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error(`Campo "${label}" vazio na expressão cron.`)
  const wildcard = trimmed === '*'
  const values = new Set<number>()
  for (const part of trimmed.split(',')) {
    const segment = part.trim()
    if (!segment) throw new Error(`Valor inválido no campo "${label}".`)
    const [rangePart, stepPart] = segment.split('/')
    if (segment.split('/').length > 2) {
      throw new Error(`Passo inválido "${segment}" no campo "${label}".`)
    }
    const step = stepPart !== undefined ? Number(stepPart) : 1
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Passo inválido "${stepPart}" no campo "${label}".`)
    }
    let start: number
    let end: number
    if (rangePart === '*') {
      start = min
      end = max
    } else if (rangePart.includes('-')) {
      const bounds = rangePart.split('-')
      if (bounds.length !== 2) {
        throw new Error(`Intervalo inválido "${rangePart}" no campo "${label}".`)
      }
      start = Number(bounds[0])
      end = Number(bounds[1])
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
        throw new Error(`Intervalo "${rangePart}" fora do limite (${min}-${max}) em "${label}".`)
      }
    } else {
      const single = Number(rangePart)
      if (!Number.isInteger(single) || single < min || single > max) {
        throw new Error(`Valor "${rangePart}" fora do limite (${min}-${max}) em "${label}".`)
      }
      start = single
      end = stepPart !== undefined ? max : single
    }
    for (let v = start; v <= end; v += step) {
      values.add(normalizeValue ? normalizeValue(v) : v)
    }
  }
  if (values.size === 0) {
    throw new Error(`Nenhum valor válido encontrado no campo "${label}".`)
  }
  return { values, wildcard }
}

export function parseCron(expression: string): ParsedCron {
  const parts = expression.trim().split(/\s+/)
  if (parts.length !== 5) {
    throw new Error('A expressão cron deve ter exatamente 5 campos (minuto hora dia mês dia-da-semana).')
  }
  const minutes = parseField(parts[0]!, 0, 59, 'minuto')
  const hours = parseField(parts[1]!, 0, 23, 'hora')
  const daysOfMonth = parseField(parts[2]!, 1, 31, 'dia do mês')
  const months = parseField(parts[3]!, 1, 12, 'mês')
  const daysOfWeek = parseField(parts[4]!, 0, 7, 'dia da semana', (v) => (v === 7 ? 0 : v))
  return {
    minutes: minutes.values,
    hours: hours.values,
    daysOfMonth: daysOfMonth.values,
    months: months.values,
    daysOfWeek: daysOfWeek.values,
    dayOfMonthWildcard: daysOfMonth.wildcard,
    dayOfWeekWildcard: daysOfWeek.wildcard,
  }
}

export function isValidCron(expression: string): boolean {
  try {
    parseCron(expression)
    return true
  } catch {
    return false
  }
}

export function matchesCron(parsed: ParsedCron, date: Date): boolean {
  if (!parsed.months.has(date.getMonth() + 1)) return false
  if (!parsed.hours.has(date.getHours())) return false
  if (!parsed.minutes.has(date.getMinutes())) return false
  const domMatch = parsed.daysOfMonth.has(date.getDate())
  const dowMatch = parsed.daysOfWeek.has(date.getDay())
  if (parsed.dayOfMonthWildcard && parsed.dayOfWeekWildcard) return true
  if (parsed.dayOfMonthWildcard) return dowMatch
  if (parsed.dayOfWeekWildcard) return domMatch
  return domMatch || dowMatch
}

export function nextCronDates(expression: string, count = 3, from = new Date()): Date[] {
  if (count <= 0) return []
  const parsed = parseCron(expression)
  const results: Date[] = []
  const cursor = new Date(from.getTime())
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)

  // Limite de 2 anos de busca (evita loop infinito em datas impossíveis como 31 de fevereiro)
  const maxLimit = new Date(from.getTime())
  maxLimit.setFullYear(maxLimit.getFullYear() + 2)

  while (results.length < count && cursor <= maxLimit) {
    if (!parsed.months.has(cursor.getMonth() + 1)) {
      cursor.setMonth(cursor.getMonth() + 1, 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }
    const domMatch = parsed.daysOfMonth.has(cursor.getDate())
    const dowMatch = parsed.daysOfWeek.has(cursor.getDay())
    const dayValid =
      parsed.dayOfMonthWildcard && parsed.dayOfWeekWildcard
        ? true
        : parsed.dayOfMonthWildcard
          ? dowMatch
          : parsed.dayOfWeekWildcard
            ? domMatch
            : domMatch || dowMatch
    if (!dayValid) {
      cursor.setDate(cursor.getDate() + 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }
    if (!parsed.hours.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0)
      continue
    }
    if (!parsed.minutes.has(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0)
      continue
    }
    results.push(new Date(cursor.getTime()))
    cursor.setMinutes(cursor.getMinutes() + 1, 0, 0)
  }

  return results
}

export function buildCronFromPreset(preset: CronPreset): string {
  if (preset.kind === 'interval') {
    if (preset.unit === 'minutes') {
      const every = Math.max(1, Math.min(59, Math.round(preset.every)))
      return every === 1 ? '* * * * *' : `*/${every} * * * *`
    }
    const every = Math.max(1, Math.min(23, Math.round(preset.every)))
    return every === 1 ? '0 * * * *' : `0 */${every} * * *`
  }
  const hour = Math.max(0, Math.min(23, Math.round(preset.hour)))
  const minute = Math.max(0, Math.min(59, Math.round(preset.minute)))
  if (preset.kind === 'daily') {
    return `${minute} ${hour} * * *`
  }
  const uniqueDays = [...new Set(preset.days.map((d) => Math.max(0, Math.min(6, d))))].sort(
    (a, b) => a - b,
  )
  const dayField = uniqueDays.length === 0 || uniqueDays.length === 7 ? '*' : uniqueDays.join(',')
  return `${minute} ${hour} * * ${dayField}`
}

const WEEKDAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function describeCron(expression: string): string {
  const trimmed = expression.trim()
  if (!isValidCron(trimmed)) return 'Expressão cron inválida'
  const [min, hour, dom, month, dow] = trimmed.split(/\s+/) as [
    string,
    string,
    string,
    string,
    string,
  ]

  if (min === '*' && hour === '*' && dom === '*' && month === '*' && dow === '*') {
    return 'A cada minuto'
  }
  const minStep = /^\*\/(\d+)$/.exec(min)
  if (minStep && hour === '*' && dom === '*' && month === '*' && dow === '*') {
    const n = Number(minStep[1])
    return n === 1 ? 'A cada minuto' : `A cada ${n} minutos`
  }
  if (min === '0' && hour === '*' && dom === '*' && month === '*' && dow === '*') {
    return 'A cada hora'
  }
  const hourStep = /^\*\/(\d+)$/.exec(hour)
  if (min === '0' && hourStep && dom === '*' && month === '*' && dow === '*') {
    const n = Number(hourStep[1])
    return n === 1 ? 'A cada hora' : `A cada ${n} horas`
  }
  if (/^\d+$/.test(min) && /^\d+$/.test(hour) && dom === '*' && month === '*') {
    const time = `${pad2(Number(hour))}:${pad2(Number(min))}`
    if (dow === '*') return `Todos os dias às ${time}`
    if (dow === '1-5') return `Seg a Sex às ${time}`
    if (dow === '0,6' || dow === '6,0') return `Sáb e Dom às ${time}`
    const parsed = parseCron(trimmed)
    const labels = [...parsed.daysOfWeek]
      .sort((a, b) => a - b)
      .map((d) => WEEKDAY_NAMES[d] ?? String(d))
    return `${labels.join(', ')} às ${time}`
  }
  return `Cron: ${trimmed}`
}
