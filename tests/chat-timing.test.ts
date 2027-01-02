import { describe, expect, it } from 'vitest'
import {
  computeActiveTurnElapsedMs,
  finalizeActiveTurn,
  finalizeInterruptedTurn,
  pauseActiveTurn,
  resumeActiveTurn,
} from '../src/shared/timing'
import {
  formatDuration,
  formatMessageTime,
  resolveTurnTimings,
} from '../src/renderer/src/lib/chat-timing'
import { markdownToPlainText } from '../src/renderer/src/lib/plain-text'
import type { ActiveTurnTiming, Run, RunEvent } from '../src/shared/types'

function makeEvent(
  id: string,
  kind: RunEvent['kind'],
  createdAt: string,
  text = id,
): RunEvent {
  return {
    id,
    runId: 'run-1',
    kind,
    text,
    createdAt,
  }
}

function makeRun(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    projectId: 'proj-1',
    title: 'Teste',
    provider: 'codex',
    model: 'gpt-5',
    autonomy: 'approve',
    status: 'completed',
    worktree: '/tmp/repo',
    branch: 'main',
    baseCommit: 'abc',
    createdAt: '2026-12-31T10:00:00.000Z',
    ...overrides,
  }
}

describe('timing compartilhado (pausa/retomada de turnos)', () => {
  it('desconta corretamente o tempo pausado em aprovação/pergunta', () => {
    let active: ActiveTurnTiming = {
      userEventId: 'u1',
      startedAt: '2026-12-31T10:00:00.000Z',
      pausedMs: 0,
    }

    // 5s de trabalho ativo -> pausa
    active = pauseActiveTurn(active, '2026-12-31T10:00:05.000Z')
    expect(active.pausedAt).toBe('2026-12-31T10:00:05.000Z')

    // Mesmo 30s depois, enquanto pausado, o tempo ativo permanece congelado em 5s
    expect(
      computeActiveTurnElapsedMs(active, Date.parse('2026-12-31T10:00:35.000Z')),
    ).toBe(5000)

    // Usuário aprova após 20s pausado
    active = resumeActiveTurn(active, '2026-12-31T10:00:25.000Z')
    expect(active.pausedAt).toBeUndefined()
    expect(active.pausedMs).toBe(20000)

    // Mais 7s de trabalho ativo -> conclusão em 10:00:32 (total ativo = 5s + 7s = 12s)
    const events = [
      makeEvent('u1', 'user', '2026-12-31T10:00:00.000Z'),
      makeEvent('a1', 'assistant', '2026-12-31T10:00:32.000Z'),
    ]
    const completed = finalizeActiveTurn(
      active,
      'completed',
      events,
      '2026-12-31T10:00:32.000Z',
    )

    expect(completed).toEqual({
      userEventId: 'u1',
      assistantEventId: 'a1',
      startedAt: '2026-12-31T10:00:00.000Z',
      completedAt: '2026-12-31T10:00:32.000Z',
      durationMs: 12000,
      status: 'completed',
    })
  })

  it('congela o tempo ativo ao cancelar ou interromper durante pausa', () => {
    const active: ActiveTurnTiming = {
      userEventId: 'u1',
      startedAt: '2026-12-31T10:00:00.000Z',
      pausedAt: '2026-12-31T10:00:04.000Z',
      pausedMs: 0,
    }
    const run = makeRun({ status: 'waiting', activeTurn: active })
    const interrupted = finalizeInterruptedTurn(
      run,
      [makeEvent('u1', 'user', '2026-12-31T10:00:00.000Z')],
      '2026-12-31T10:05:00.000Z',
    )

    expect(interrupted.status).toBe('interrupted')
    expect(interrupted.activeTurn).toBeUndefined()
    expect(interrupted.turns).toHaveLength(1)
    expect(interrupted.turns?.[0]).toMatchObject({
      durationMs: 4000,
      completedAt: '2026-12-31T10:05:00.000Z',
      status: 'interrupted',
    })
  })
})

describe('formatação de duração e horários', () => {
  it('formata durações compactas no modo ao vivo e finalizado', () => {
    expect(formatDuration(400, { live: true })).toBe('0s')
    expect(formatDuration(400)).toBe('< 1s')
    expect(formatDuration(12_400)).toBe('12s')
    expect(formatDuration(60_000)).toBe('1m')
    expect(formatDuration(84_000)).toBe('1m 24s')
    expect(formatDuration(3_720_000)).toBe('1h 2m')
  })

  it('formata horário curto para mesmo dia e inclui data para outros dias/anos', () => {
    const ref = new Date(2026, 11, 31, 15, 0, 0)
    const sameDay = new Date(2026, 11, 31, 9, 5, 8).toISOString()
    const otherDay = new Date(2026, 11, 30, 14, 32, 19).toISOString()
    const otherYear = new Date(2025, 0, 2, 8, 4, 3).toISOString()

    expect(formatMessageTime(sameDay, ref)).toEqual({
      label: '09:05',
      full: '31/12/2026 às 09:05:08',
    })
    expect(formatMessageTime(otherDay, ref)).toEqual({
      label: '30/12 14:32',
      full: '30/12/2026 às 14:32:19',
    })
    expect(formatMessageTime(otherYear, ref)).toEqual({
      label: '02/01/2025 08:04',
      full: '02/01/2025 às 08:04:03',
    })
  })
})

describe('resolveTurnTimings', () => {
  it('associa turnos gravados às respostas finais e trata turnos cancelados sem resposta', () => {
    const events = [
      makeEvent('u1', 'user', '2026-12-31T10:00:00.000Z'),
      makeEvent('a1', 'assistant', '2026-12-31T10:00:10.000Z'),
      makeEvent('u2', 'user', '2026-12-31T10:01:00.000Z'),
      makeEvent('t1', 'tool', '2026-12-31T10:01:03.000Z'),
    ]
    const run = makeRun({
      status: 'cancelled',
      turns: [
        {
          userEventId: 'u1',
          assistantEventId: 'a1',
          startedAt: '2026-12-31T10:00:00.000Z',
          completedAt: '2026-12-31T10:00:10.000Z',
          durationMs: 10000,
          status: 'completed',
        },
        {
          userEventId: 'u2',
          startedAt: '2026-12-31T10:01:00.000Z',
          completedAt: '2026-12-31T10:01:06.000Z',
          durationMs: 6000,
          status: 'cancelled',
        },
      ],
    })

    const resolved = resolveTurnTimings(events, run)
    expect(resolved.byEventId.get('a1')?.durationMs).toBe(10000)
    expect(resolved.standaloneAfterEventId.get('t1')).toMatchObject({
      durationMs: 6000,
      status: 'cancelled',
    })
    expect(resolved.lastCompletedTurn?.durationMs).toBe(6000)
  })

  it('estima duração para conversas antigas sem metadados de turno', () => {
    const events = [
      makeEvent('u1', 'user', '2026-12-31T10:00:00.000Z'),
      makeEvent('a1', 'assistant', '2026-12-31T10:00:15.000Z'),
    ]
    const run = makeRun({ status: 'completed' })

    const resolved = resolveTurnTimings(events, run)
    const timing = resolved.byEventId.get('a1')
    expect(timing).toMatchObject({
      durationMs: 15000,
      estimated: true,
      status: 'completed',
    })
  })
})

describe('markdownToPlainText', () => {
  it('remove marcações Markdown preservando conteúdo, identificadores snake_case e blocos de código', () => {
    const md = [
      '# Título Principal',
      '',
      'Texto com **negrito**, *itálico*, ~~tachado~~ e `codigo_inline`.',
      'Preserva snake_case_variable e [link útil](https://example.com).',
      '',
      '> Citação importante',
      '',
      '- [x] Item concluído',
      '1. Primeiro passo',
      '',
      '```ts',
      'const total_ms = 1200',
      'console.log(total_ms)',
      '```',
      '',
      '| Coluna A | Coluna B |',
      '| --- | --- |',
      '| **Valor 1** | Valor 2 |',
    ].join('\n')

    expect(markdownToPlainText(md)).toBe(
      [
        'Título Principal',
        '',
        'Texto com negrito, itálico, tachado e codigo_inline.',
        'Preserva snake_case_variable e link útil.',
        '',
        'Citação importante',
        '',
        'Item concluído',
        'Primeiro passo',
        '',
        'const total_ms = 1200',
        'console.log(total_ms)',
        '',
        'Coluna A\tColuna B',
        'Valor 1\tValor 2',
      ].join('\n'),
    )
  })
})
