import type { RunEvent } from '../../../shared/types'

export type ChatBlock =
  | { type: 'event'; event: RunEvent }
  | { type: 'trace-group'; id: string; events: RunEvent[]; isLive: boolean }

/**
 * Agrupa eventos consecutivos do tipo `tool` em blocos colapsáveis e marca
 * apenas o último grupo como ativo quando a execução ainda está em andamento.
 */
export function groupRunEvents(events: RunEvent[], isRunActive: boolean): ChatBlock[] {
  const blocks: ChatBlock[] = []
  let buffer: RunEvent[] = []

  const flush = (isLast: boolean) => {
    if (buffer.length === 0) return
    blocks.push({
      type: 'trace-group',
      id: buffer[0].id,
      events: buffer,
      isLive: isLast && isRunActive,
    })
    buffer = []
  }

  for (const event of events) {
    if (event.kind === 'tool') {
      buffer.push(event)
      continue
    }
    flush(false)
    blocks.push({ type: 'event', event })
  }

  flush(true)
  return blocks
}
