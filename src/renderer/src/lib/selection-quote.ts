export interface SelectionRect {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

export interface SelectionPopoverPosition {
  top: number
  left: number
  placement: 'top' | 'bottom'
}

const POPOVER_GAP = 8
const VIEWPORT_PADDING = 8
const ESTIMATED_POPOVER_HEIGHT = 36
const ESTIMATED_POPOVER_HALF_WIDTH = 56

/**
 * Normalizes raw browser selection text while preserving intentional internal line breaks.
 */
export function normalizeSelectedText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim()
}

/**
 * Formats a quoted excerpt and user follow-up prompt as a Markdown blockquote message.
 */
export function formatQuotedPrompt(quote: string, prompt: string): string {
  const cleanQuote = normalizeSelectedText(quote)
  const cleanPrompt = prompt.trim()
  if (!cleanQuote) return prompt

  const quotedLines = cleanQuote
    .split('\n')
    .map((line) => (line.trim().length > 0 ? `> ${line}` : '>'))
    .join('\n')

  if (!cleanPrompt) return quotedLines
  return `${quotedLines}\n\n${cleanPrompt}`
}

/**
 * Extracts a leading Markdown blockquote and follow-up body from a user message.
 * Returns null when the message does not follow the quoted-prompt structure.
 */
export function parseQuotedMessage(text: string): { quote: string; body: string } | null {
  const normalized = text.replace(/\r\n?/g, '\n')
  if (!normalized.startsWith('>')) return null

  const lines = normalized.split('\n')
  const quoteLines: string[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (line.startsWith('> ')) {
      quoteLines.push(line.slice(2))
      index += 1
    } else if (line === '>') {
      quoteLines.push('')
      index += 1
    } else {
      break
    }
  }

  if (quoteLines.length === 0 || index >= lines.length) return null
  if (lines[index].trim() !== '') return null

  const body = lines.slice(index + 1).join('\n').trim()
  const quote = quoteLines.join('\n').trim()
  if (!quote || !body) return null

  return { quote, body }
}

/**
 * Computes coordinates relative to a scroll container for the floating "Pergunte" action.
 * Returns null when the selection is completely outside the visible container bounds.
 */
export function computeSelectionPopoverPosition(
  selectionRect: SelectionRect,
  containerRect: SelectionRect,
): SelectionPopoverPosition | null {
  if (selectionRect.width === 0 && selectionRect.height === 0) return null

  const isOutsideVertical =
    selectionRect.bottom < containerRect.top || selectionRect.top > containerRect.bottom
  const isOutsideHorizontal =
    selectionRect.right < containerRect.left || selectionRect.left > containerRect.right
  if (isOutsideVertical || isOutsideHorizontal) return null

  const relativeTop = selectionRect.top - containerRect.top
  const relativeBottom = selectionRect.bottom - containerRect.top
  const centerX = selectionRect.left - containerRect.left + selectionRect.width / 2

  const minLeft = Math.min(containerRect.width / 2, ESTIMATED_POPOVER_HALF_WIDTH + VIEWPORT_PADDING)
  const maxLeft = Math.max(
    minLeft,
    containerRect.width - ESTIMATED_POPOVER_HALF_WIDTH - VIEWPORT_PADDING,
  )
  const left = Math.min(Math.max(centerX, minLeft), maxLeft)

  const fitsAbove = relativeTop >= ESTIMATED_POPOVER_HEIGHT + POPOVER_GAP + VIEWPORT_PADDING
  if (fitsAbove) {
    return {
      top: Math.max(VIEWPORT_PADDING, relativeTop - POPOVER_GAP),
      left,
      placement: 'top',
    }
  }

  return {
    top: Math.min(
      containerRect.height - ESTIMATED_POPOVER_HEIGHT - VIEWPORT_PADDING,
      Math.max(VIEWPORT_PADDING, relativeBottom + POPOVER_GAP),
    ),
    left,
    placement: 'bottom',
  }
}
