import { useCallback, useEffect, useState, type RefObject } from 'react'
import { CornerDownRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  computeSelectionPopoverPosition,
  normalizeSelectedText,
  type SelectionPopoverPosition,
} from '@/lib/selection-quote'
import { cn } from '@/lib/utils'

interface ActiveSelection {
  text: string
  position: SelectionPopoverPosition
}

function findQuoteSource(node: Node | null): Element | null {
  const element = node instanceof Element ? node : node?.parentElement ?? null
  return element?.closest('[data-quote-source="assistant"]') ?? null
}

function isInsideEditable(node: Node | null): boolean {
  const element = node instanceof Element ? node : node?.parentElement ?? null
  return Boolean(element?.closest('input, textarea, [contenteditable="true"]'))
}

/**
 * Floating "Pergunte" toolbar anchored to text selected inside assistant messages.
 */
export function SelectionQuoteToolbar({
  containerRef,
  onAsk,
  disabled = false,
}: {
  containerRef: RefObject<HTMLElement | null>
  onAsk: (selectedText: string) => void
  disabled?: boolean
}) {
  const [selection, setSelection] = useState<ActiveSelection | null>(null)

  const updateSelection = useCallback(() => {
    if (disabled) {
      setSelection(null)
      return
    }

    const container = containerRef.current
    if (!container) {
      setSelection(null)
      return
    }

    const winSelection = window.getSelection()
    if (!winSelection || winSelection.isCollapsed || winSelection.rangeCount === 0) {
      setSelection(null)
      return
    }

    const anchorSource = findQuoteSource(winSelection.anchorNode)
    const focusSource = findQuoteSource(winSelection.focusNode)
    if (
      !anchorSource ||
      !focusSource ||
      !container.contains(anchorSource) ||
      !container.contains(focusSource) ||
      isInsideEditable(winSelection.anchorNode) ||
      isInsideEditable(winSelection.focusNode)
    ) {
      setSelection(null)
      return
    }

    const text = normalizeSelectedText(winSelection.toString())
    if (!text) {
      setSelection(null)
      return
    }

    const range = winSelection.getRangeAt(0)
    const rangeRect = range.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    const position = computeSelectionPopoverPosition(rangeRect, containerRect)
    if (!position) {
      setSelection(null)
      return
    }

    setSelection({ text, position })
  }, [containerRef, disabled])

  useEffect(() => {
    let frameId = 0
    const scheduleUpdate = () => {
      cancelAnimationFrame(frameId)
      frameId = requestAnimationFrame(updateSelection)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelection(null)
      }
    }

    const container = containerRef.current
    document.addEventListener('selectionchange', scheduleUpdate)
    document.addEventListener('mouseup', scheduleUpdate)
    document.addEventListener('keyup', scheduleUpdate)
    document.addEventListener('keydown', handleKeyDown)
    container?.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true })
    window.addEventListener('resize', scheduleUpdate, { passive: true })

    return () => {
      cancelAnimationFrame(frameId)
      document.removeEventListener('selectionchange', scheduleUpdate)
      document.removeEventListener('mouseup', scheduleUpdate)
      document.removeEventListener('keyup', scheduleUpdate)
      document.removeEventListener('keydown', handleKeyDown)
      container?.removeEventListener('scroll', scheduleUpdate, { capture: true })
      window.removeEventListener('resize', scheduleUpdate)
    }
  }, [containerRef, updateSelection])

  if (!selection) return null

  return (
    <div
      role="toolbar"
      aria-label="Ações para texto selecionado"
      style={{
        top: `${selection.position.top}px`,
        left: `${selection.position.left}px`,
      }}
      className={cn(
        'pointer-events-auto absolute z-20 -translate-x-1/2 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95 duration-100',
        selection.position.placement === 'top' && '-translate-y-full',
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const picked = selection.text
          window.getSelection()?.removeAllRanges()
          setSelection(null)
          onAsk(picked)
        }}
      >
        <CornerDownRight data-icon="inline-start" />
        Pergunte
      </Button>
    </div>
  )
}
