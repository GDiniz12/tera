import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  ListOrdered,
  Pause,
  Pencil,
  Play,
  Trash2,
  X,
} from 'lucide-react'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { parseQuotedMessage } from '@/lib/selection-quote'
import { AttachmentFileIcon } from './attachments'
import type { QueuedPrompt } from '../../../shared/types'

export function PromptQueue({
  items,
  paused,
  running,
  onUpdate,
  onRemove,
  onReorder,
  onClear,
  onTogglePaused,
}: {
  items: QueuedPrompt[]
  paused: boolean
  running: boolean
  onUpdate: (
    promptId: string,
    text: string,
    removeAttachmentIds?: string[],
  ) => Promise<void>
  onRemove: (promptId: string) => Promise<void>
  onReorder: (promptId: string, direction: 'up' | 'down') => Promise<void>
  onClear: () => Promise<void>
  onTogglePaused: (paused: boolean) => Promise<void>
}) {
  const [open, setOpen] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftText, setDraftText] = useState('')
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (editingId && !items.some((item) => item.id === editingId)) {
      setEditingId(null)
      setDraftText('')
      setRemovedAttachmentIds([])
    }
  }, [editingId, items])

  useEffect(() => {
    if (!editingId) return
    const frameId = requestAnimationFrame(() => {
      const target = editTextareaRef.current
      if (!target) return
      target.focus()
      target.setSelectionRange(target.value.length, target.value.length)
    })
    return () => cancelAnimationFrame(frameId)
  }, [editingId])

  if (items.length === 0) return null

  function startEdit(item: QueuedPrompt) {
    setOpen(true)
    setEditingId(item.id)
    setDraftText(item.text)
    setRemovedAttachmentIds([])
  }

  function cancelEdit() {
    setEditingId(null)
    setDraftText('')
    setRemovedAttachmentIds([])
  }

  async function saveEdit(item: QueuedPrompt) {
    const remainingAttachments = (item.attachments ?? []).filter(
      (att) => !removedAttachmentIds.includes(att.id),
    )
    if (!draftText.trim() && remainingAttachments.length === 0) return
    setSaving(true)
    try {
      await onUpdate(
        item.id,
        draftText.trim(),
        removedAttachmentIds.length ? removedAttachmentIds : undefined,
      )
      cancelEdit()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      data-slot="prompt-queue"
      className="mb-2 overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-1.5">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 gap-1.5 px-1.5 text-xs font-medium"
          >
            {open ? <ChevronDown data-icon="inline-start" /> : <ChevronRight data-icon="inline-start" />}
            <ListOrdered data-icon="inline-start" />
            <span>Fila</span>
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
              {items.length}
            </Badge>
            {paused ? (
              <Badge variant="outline" className="h-4 px-1.5 text-[10px] text-muted-foreground">
                Pausada
              </Badge>
            ) : null}
          </Button>
        </CollapsibleTrigger>
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant={paused && !running ? 'default' : 'ghost'}
                className="h-6 px-2 text-xs"
                onClick={() => void onTogglePaused(!paused)}
              >
                {paused ? (
                  <>
                    <Play data-icon="inline-start" />
                    Retomar
                  </>
                ) : (
                  <>
                    <Pause data-icon="inline-start" />
                    Pausar
                  </>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {paused
                ? running
                  ? 'Retomar envio automático ao final do turno atual'
                  : 'Retomar e enviar o próximo prompt agora'
                : 'Pausar envio automático da fila'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 px-2 text-xs text-muted-foreground"
                onClick={() => void onClear()}
              >
                <Trash2 data-icon="inline-start" />
                Limpar
              </Button>
            </TooltipTrigger>
            <TooltipContent>Limpar toda a fila</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <CollapsibleContent>
        <Separator />
        <div className="flex max-h-52 flex-col divide-y overflow-y-auto">
          {items.map((item, index) => {
            const isEditing = editingId === item.id
            const parsedQuote = parseQuotedMessage(item.text)
            const visibleAttachments = (item.attachments ?? []).filter(
              (att) => !isEditing || !removedAttachmentIds.includes(att.id),
            )
            const canSave =
              !saving && (Boolean(draftText.trim()) || visibleAttachments.length > 0)

            return (
              <div
                key={item.id}
                data-slot="prompt-queue-item"
                className="flex flex-col gap-1.5 px-3 py-2 text-xs"
              >
                {isEditing ? (
                  <div className="flex flex-col gap-2">
                    <Textarea
                      ref={editTextareaRef}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      rows={2}
                      aria-label="Editar prompt na fila"
                      className="min-h-14 resize-none text-xs"
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          cancelEdit()
                        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                          e.preventDefault()
                          if (canSave) void saveEdit(item)
                        }
                      }}
                    />
                    {visibleAttachments.length > 0 ? (
                      <AttachmentGroup className="w-full">
                        {visibleAttachments.map((att) => (
                          <Attachment key={att.id} size="sm" className="max-w-52">
                            <AttachmentMedia variant="icon">
                              <AttachmentFileIcon mediaType={att.mediaType} name={att.name} />
                            </AttachmentMedia>
                            <AttachmentContent>
                              <AttachmentTitle>{att.name}</AttachmentTitle>
                            </AttachmentContent>
                            <AttachmentActions>
                              <AttachmentAction
                                aria-label={`Remover ${att.name}`}
                                title="Remover anexo"
                                onClick={() =>
                                  setRemovedAttachmentIds((prev) => [...prev, att.id])
                                }
                              >
                                <X />
                              </AttachmentAction>
                            </AttachmentActions>
                          </Attachment>
                        ))}
                      </AttachmentGroup>
                    ) : null}
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={saving}
                        onClick={cancelEdit}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        disabled={!canSave}
                        onClick={() => void saveEdit(item)}
                      >
                        <Check data-icon="inline-start" />
                        Salvar
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <Badge
                      variant="outline"
                      className="mt-0.5 h-5 min-w-5 justify-center px-1 font-mono text-[10px] tabular-nums text-muted-foreground"
                    >
                      {index + 1}
                    </Badge>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      {parsedQuote ? (
                        <div className="flex flex-col gap-1">
                          <div className="flex items-start gap-1 border-l-2 border-muted-foreground/40 pl-1.5 text-[11px] text-muted-foreground">
                            <CornerDownRight className="mt-0.5 size-3 shrink-0" aria-hidden />
                            <span className="line-clamp-1">{parsedQuote.quote}</span>
                          </div>
                          {parsedQuote.body ? (
                            <p className="line-clamp-2 whitespace-pre-wrap break-words text-foreground">
                              {parsedQuote.body}
                            </p>
                          ) : null}
                        </div>
                      ) : item.text ? (
                        <p className="line-clamp-2 whitespace-pre-wrap break-words text-foreground">
                          {item.text}
                        </p>
                      ) : null}
                      {visibleAttachments.length > 0 ? (
                        <AttachmentGroup className="w-full">
                          {visibleAttachments.map((att) => (
                            <Attachment key={att.id} size="sm" className="max-w-44">
                              <AttachmentMedia variant="icon">
                                <AttachmentFileIcon mediaType={att.mediaType} name={att.name} />
                              </AttachmentMedia>
                              <AttachmentContent>
                                <AttachmentTitle>{att.name}</AttachmentTitle>
                              </AttachmentContent>
                            </Attachment>
                          ))}
                        </AttachmentGroup>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            disabled={index === 0}
                            aria-label="Mover prompt para cima"
                            onClick={() => void onReorder(item.id, 'up')}
                          >
                            <ArrowUp />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Mover para cima</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            disabled={index === items.length - 1}
                            aria-label="Mover prompt para baixo"
                            onClick={() => void onReorder(item.id, 'down')}
                          >
                            <ArrowDown />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Mover para baixo</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label="Editar prompt na fila"
                            onClick={() => startEdit(item)}
                          >
                            <Pencil />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Editar</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label="Remover prompt da fila"
                            onClick={() => void onRemove(item.id)}
                          >
                            <X />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Remover</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
