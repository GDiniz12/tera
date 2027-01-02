import type { ActiveTurnTiming, CompletedTurnTiming, Run, RunEvent } from './types'

function parseTimestamp(iso: string): number {
  const value = Date.parse(iso)
  return Number.isFinite(value) ? value : 0
}

export function pauseActiveTurn(activeTurn: ActiveTurnTiming, nowIso: string): ActiveTurnTiming {
  if (activeTurn.pausedAt) return activeTurn
  return {
    ...activeTurn,
    pausedAt: nowIso,
  }
}

export function resumeActiveTurn(activeTurn: ActiveTurnTiming, nowIso: string): ActiveTurnTiming {
  if (!activeTurn.pausedAt) return activeTurn
  const pauseDelta = Math.max(0, parseTimestamp(nowIso) - parseTimestamp(activeTurn.pausedAt))
  return {
    userEventId: activeTurn.userEventId,
    startedAt: activeTurn.startedAt,
    pausedMs: activeTurn.pausedMs + pauseDelta,
  }
}

export function computeActiveTurnElapsedMs(activeTurn: ActiveTurnTiming, nowMs: number): number {
  const startedMs = parseTimestamp(activeTurn.startedAt)
  if (startedMs <= 0) return 0
  const effectiveEndMs = activeTurn.pausedAt ? parseTimestamp(activeTurn.pausedAt) : nowMs
  return Math.max(0, effectiveEndMs - startedMs - activeTurn.pausedMs)
}

function findTurnAssistantEventId(
  events: RunEvent[],
  userEventId: string | undefined,
  startedAt: string,
): string | undefined {
  let startIndex = 0
  if (userEventId) {
    const idx = events.findIndex((event) => event.id === userEventId)
    if (idx >= 0) startIndex = idx + 1
  }
  const startedMs = parseTimestamp(startedAt)
  let lastAssistantId: string | undefined
  for (let i = startIndex; i < events.length; i++) {
    const event = events[i]
    if (event.kind === 'user' && userEventId && i > startIndex) break
    if (event.kind === 'assistant') {
      if (userEventId || parseTimestamp(event.createdAt) >= startedMs) {
        lastAssistantId = event.id
      }
    }
  }
  return lastAssistantId
}

export function finalizeActiveTurn(
  activeTurn: ActiveTurnTiming,
  status: CompletedTurnTiming['status'],
  events: RunEvent[],
  nowIso: string,
): CompletedTurnTiming {
  const nowMs = parseTimestamp(nowIso)
  const durationMs = computeActiveTurnElapsedMs(activeTurn, nowMs)
  const assistantEventId = findTurnAssistantEventId(
    events,
    activeTurn.userEventId,
    activeTurn.startedAt,
  )
  return {
    ...(activeTurn.userEventId ? { userEventId: activeTurn.userEventId } : {}),
    ...(assistantEventId ? { assistantEventId } : {}),
    startedAt: activeTurn.startedAt,
    completedAt: nowIso,
    durationMs,
    status,
  }
}

export function finalizeInterruptedTurn(run: Run, events: RunEvent[], nowIso: string): Run {
  if (!run.activeTurn) {
    return { ...run, status: 'interrupted' }
  }
  const completed = finalizeActiveTurn(run.activeTurn, 'interrupted', events, nowIso)
  return {
    ...run,
    activeTurn: undefined,
    status: 'interrupted',
    turns: [...(run.turns ?? []), completed],
  }
}
