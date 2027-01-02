import type { CompletedTurnTiming, Run, RunEvent } from '../../../shared/types'

export interface ResolvedTurnTiming extends CompletedTurnTiming {
  estimated?: boolean
}

export interface TurnTimingResolution {
  byEventId: Map<string, ResolvedTurnTiming>
  standaloneAfterEventId: Map<string, ResolvedTurnTiming>
  lastCompletedTurn?: ResolvedTurnTiming
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatDuration(ms: number, options?: { live?: boolean }): string {
  if (!Number.isFinite(ms) || ms < 0) return options?.live ? '0s' : '< 1s'
  if (ms < 1000) return options?.live ? '0s' : '< 1s'
  const totalSeconds = Math.floor(ms / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) {
    if (minutes > 0) return `${hours}h ${minutes}m`
    if (seconds > 0) return `${hours}h ${seconds}s`
    return `${hours}h`
  }
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

export function formatMessageTime(iso: string, now: Date = new Date()): { label: string; full: string } {
  if (!iso) return { label: '', full: '' }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return { label: '', full: '' }
  const hh = pad2(date.getHours())
  const mm = pad2(date.getMinutes())
  const ss = pad2(date.getSeconds())
  const dd = pad2(date.getDate())
  const month = pad2(date.getMonth() + 1)
  const year = date.getFullYear()

  const sameYear = year === now.getFullYear()
  const sameDay = sameYear && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()

  const label = sameDay
    ? `${hh}:${mm}`
    : sameYear
      ? `${dd}/${month} ${hh}:${mm}`
      : `${dd}/${month}/${year} ${hh}:${mm}`

  return {
    label,
    full: `${dd}/${month}/${year} às ${hh}:${mm}:${ss}`,
  }
}

export function turnStatusLabel(status: CompletedTurnTiming['status']): string {
  switch (status) {
    case 'completed':
      return 'Concluído'
    case 'failed':
      return 'Falhou'
    case 'cancelled':
      return 'Cancelado'
    case 'interrupted':
      return 'Interrompido'
  }
}

interface EventTurnSlice {
  userEvent: RunEvent
  events: RunEvent[]
}

function sliceEventTurns(events: RunEvent[]): EventTurnSlice[] {
  const slices: EventTurnSlice[] = []
  let current: EventTurnSlice | null = null
  for (const event of events) {
    if (event.kind === 'user') {
      current = { userEvent: event, events: [] }
      slices.push(current)
      continue
    }
    if (current) {
      current.events.push(event)
    }
  }
  return slices
}

function findLastKind(events: RunEvent[], kind: RunEvent['kind']): RunEvent | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].kind === kind) return events[i]
  }
  return undefined
}

export function resolveTurnTimings(events: RunEvent[], run: Run): TurnTimingResolution {
  const byEventId = new Map<string, ResolvedTurnTiming>()
  const standaloneAfterEventId = new Map<string, ResolvedTurnTiming>()
  const eventIds = new Set(events.map((event) => event.id))
  const slices = sliceEventTurns(events)
  const sliceByUserEventId = new Map<string, EventTurnSlice>()
  for (const slice of slices) {
    sliceByUserEventId.set(slice.userEvent.id, slice)
  }

  const recordedByUserEventId = new Map<string, CompletedTurnTiming>()
  const recordedTurns = run.turns ?? []
  for (const turn of recordedTurns) {
    if (turn.userEventId) {
      recordedByUserEventId.set(turn.userEventId, turn)
    }
  }

  let lastCompletedTurn: ResolvedTurnTiming | undefined

  const attachTurn = (turn: ResolvedTurnTiming, slice?: EventTurnSlice) => {
    lastCompletedTurn = turn
    if (turn.assistantEventId && eventIds.has(turn.assistantEventId)) {
      byEventId.set(turn.assistantEventId, turn)
      return
    }
    if (slice) {
      const lastAssistant = findLastKind(slice.events, 'assistant')
      if (lastAssistant) {
        byEventId.set(lastAssistant.id, turn)
        return
      }
      const lastError = findLastKind(slice.events, 'error')
      if (lastError) {
        byEventId.set(lastError.id, turn)
        return
      }
      const anchor = slice.events[slice.events.length - 1] ?? slice.userEvent
      standaloneAfterEventId.set(anchor.id, turn)
    }
  }

  const isRunActive = ['starting', 'running', 'waiting'].includes(run.status)
  const activeUserEventId = run.activeTurn?.userEventId

  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i]
    const recorded = recordedByUserEventId.get(slice.userEvent.id)
    if (recorded) {
      attachTurn(recorded, slice)
      continue
    }
    const isLastSlice = i === slices.length - 1
    if (isRunActive && (activeUserEventId === slice.userEvent.id || (!activeUserEventId && isLastSlice))) {
      continue
    }
    // Estimativa para conversas legadas que não possuem metadados explícitos de turno
    const lastAssistant = findLastKind(slice.events, 'assistant')
    const lastError = findLastKind(slice.events, 'error')
    const target = lastAssistant ?? lastError
    if (!target) continue
    const startMs = Date.parse(slice.userEvent.createdAt)
    const endMs = Date.parse(target.createdAt)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue
    const status: CompletedTurnTiming['status'] =
      lastAssistant
        ? 'completed'
        : isLastSlice && (run.status === 'cancelled' || run.status === 'interrupted')
          ? run.status
          : 'failed'
    attachTurn(
      {
        userEventId: slice.userEvent.id,
        ...(lastAssistant ? { assistantEventId: lastAssistant.id } : {}),
        startedAt: slice.userEvent.createdAt,
        completedAt: target.createdAt,
        durationMs: Math.max(0, endMs - startMs),
        status,
        estimated: true,
      },
      slice,
    )
  }

  // Turnos gravados sem userEventId (ex: falha antes de registrar evento de usuário)
  for (const turn of recordedTurns) {
    if (turn.userEventId && sliceByUserEventId.has(turn.userEventId)) continue
    attachTurn(turn)
  }

  return {
    byEventId,
    standaloneAfterEventId,
    lastCompletedTurn,
  }
}
