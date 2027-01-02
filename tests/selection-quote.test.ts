import { describe, expect, it } from 'vitest'
import {
  computeSelectionPopoverPosition,
  formatQuotedPrompt,
  normalizeSelectedText,
  parseQuotedMessage,
} from '../src/renderer/src/lib/selection-quote'

describe('selection-quote helpers', () => {
  it('normalizes line endings and trims outer whitespace while keeping internal newlines', () => {
    expect(normalizeSelectedText('  linha 1\r\n\r\nlinha 2  ')).toBe('linha 1\n\nlinha 2')
    expect(normalizeSelectedText('   \n\t  ')).toBe('')
  })

  it('formats single and multi-line quotes as markdown blockquotes before the user prompt', () => {
    expect(formatQuotedPrompt('const total = 42', 'Por que 42?')).toBe(
      '> const total = 42\n\nPor que 42?',
    )

    expect(formatQuotedPrompt('primeira linha\n\nsegunda linha', 'Explique melhor')).toBe(
      '> primeira linha\n>\n> segunda linha\n\nExplique melhor',
    )

    expect(formatQuotedPrompt('   ', 'Sem citação')).toBe('Sem citação')
  })

  it('parses quoted user messages and ignores plain or malformed messages', () => {
    expect(parseQuotedMessage('> trecho citado\n\nQual o impacto disso?')).toEqual({
      quote: 'trecho citado',
      body: 'Qual o impacto disso?',
    })

    expect(parseQuotedMessage('> linha A\n>\n> linha B\n\nDetalhe a linha B')).toEqual({
      quote: 'linha A\n\nlinha B',
      body: 'Detalhe a linha B',
    })

    expect(parseQuotedMessage('Mensagem normal sem citação')).toBeNull()
    expect(parseQuotedMessage('> apenas citação sem pergunta')).toBeNull()
  })

  it('positions the floating button above the selection and flips below near the top edge', () => {
    const container = { top: 100, bottom: 700, left: 50, right: 850, width: 800, height: 600 }

    const above = computeSelectionPopoverPosition(
      { top: 300, bottom: 320, left: 300, right: 500, width: 200, height: 20 },
      container,
    )
    expect(above).toEqual({ top: 192, left: 350, placement: 'top' })

    const nearTop = computeSelectionPopoverPosition(
      { top: 112, bottom: 132, left: 300, right: 500, width: 200, height: 20 },
      container,
    )
    expect(nearTop?.placement).toBe('bottom')
    expect(nearTop?.top).toBe(40)
  })

  it('clamps horizontal coordinates within container bounds and hides when out of view', () => {
    const container = { top: 0, bottom: 500, left: 0, right: 400, width: 400, height: 500 }

    const leftEdge = computeSelectionPopoverPosition(
      { top: 200, bottom: 220, left: 4, right: 20, width: 16, height: 20 },
      container,
    )
    expect(leftEdge?.left).toBe(64)

    const rightEdge = computeSelectionPopoverPosition(
      { top: 200, bottom: 220, left: 380, right: 396, width: 16, height: 20 },
      container,
    )
    expect(rightEdge?.left).toBe(336)

    const outOfView = computeSelectionPopoverPosition(
      { top: -80, bottom: -20, left: 100, right: 200, width: 100, height: 60 },
      container,
    )
    expect(outOfView).toBeNull()
  })
})
