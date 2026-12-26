import { describe, expect, it } from 'vitest'
import { groupRunEvents } from '../src/renderer/src/lib/chat-events'
import type { RunEvent } from '../src/shared/types'

function makeEvent(id: string, kind: RunEvent['kind'], text = id): RunEvent {
  return {
    id,
    runId: 'run-1',
    kind,
    text,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('groupRunEvents', () => {
  it('agrupa eventos tool consecutivos em um único trace-group', () => {
    const blocks = groupRunEvents(
      [
        makeEvent('u1', 'user'),
        makeEvent('t1', 'tool', 'read file'),
        makeEvent('t2', 'tool', 'edit file'),
        makeEvent('a1', 'assistant', 'Feito'),
      ],
      false,
    )

    expect(blocks).toHaveLength(3)
    expect(blocks[0]).toMatchObject({ type: 'event', event: { id: 'u1' } })
    expect(blocks[1]).toMatchObject({
      type: 'trace-group',
      id: 't1',
      isLive: false,
    })
    if (blocks[1]?.type === 'trace-group') {
      expect(blocks[1].events.map((e) => e.id)).toEqual(['t1', 't2'])
    }
    expect(blocks[2]).toMatchObject({ type: 'event', event: { id: 'a1' } })
  })

  it('separa grupos tool quando há eventos de outro tipo no meio', () => {
    const blocks = groupRunEvents(
      [
        makeEvent('t1', 'tool'),
        makeEvent('a1', 'assistant'),
        makeEvent('t2', 'tool'),
        makeEvent('t3', 'tool'),
      ],
      true,
    )

    expect(blocks).toHaveLength(3)
    expect(blocks[0]).toMatchObject({ type: 'trace-group', id: 't1', isLive: false })
    expect(blocks[1]).toMatchObject({ type: 'event', event: { id: 'a1' } })
    expect(blocks[2]).toMatchObject({ type: 'trace-group', id: 't2', isLive: true })
  })

  it('marca isLive como false quando o último bloco é tool mas a execução terminou', () => {
    const blocks = groupRunEvents([makeEvent('t1', 'tool'), makeEvent('t2', 'tool')], false)

    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ type: 'trace-group', id: 't1', isLive: false })
  })

  it('marca isLive como false para grupos anteriores mesmo com execução ativa', () => {
    const blocks = groupRunEvents(
      [makeEvent('t1', 'tool'), makeEvent('a1', 'assistant')],
      true,
    )

    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ type: 'trace-group', id: 't1', isLive: false })
  })
})
