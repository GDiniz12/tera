import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CornerDownRight, ListPlus, Mic, Paperclip, Square, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputAttachments,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useVoiceDictation } from '@/hooks/use-voice-dictation'
import { formatRecordingTime, insertDictatedText } from '@/lib/dictation'
import { resolveSubmittedAttachments } from '@/lib/attachments'
import { cn } from '@/lib/utils'
import { AttachmentFileIcon, formatAttachmentType, isPreviewableImage } from './attachments'
import { ModelSelector, type ModelSelection } from './model-selector'
import { PermissionSelector } from './permission-selector'
import type {
  AttachmentInput,
  Autonomy,
  ModelOption,
  Provider,
  ProviderInfo,
} from '../../../shared/types'

const MAX_FILES = 10
const MAX_FILE_SIZE = 15 * 1024 * 1024

function ComposerHeaderBar({
  quotedText,
  onClearQuote,
  disabled,
}: {
  quotedText?: string | null
  onClearQuote?: () => void
  disabled?: boolean
}) {
  const attachments = usePromptInputAttachments()
  const hasQuote = Boolean(quotedText)
  const hasFiles = attachments.files.length > 0
  if (!hasQuote && !hasFiles) return null

  return (
    <PromptInputHeader className="flex-col items-stretch gap-2 px-3 pt-2 pb-0">
      {hasQuote && (
        <div
          data-slot="prompt-quote"
          className="flex w-full items-start gap-2 rounded-lg border bg-muted/50 px-2.5 py-2 text-xs text-muted-foreground"
        >
          <CornerDownRight className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <p
            className="min-w-0 flex-1 line-clamp-2 whitespace-pre-wrap break-words"
            title={quotedText ?? undefined}
          >
            {quotedText}
          </p>
          {onClearQuote && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={disabled}
              aria-label="Remover citação"
              title="Remover citação"
              onClick={onClearQuote}
            >
              <X />
            </Button>
          )}
        </div>
      )}
      {hasFiles && (
        <AttachmentGroup className="w-full">
          {attachments.files.map((file) => {
            const name = file.filename || 'anexo'
            const mediaType = file.mediaType || 'application/octet-stream'
            const isImage = isPreviewableImage(mediaType) && Boolean(file.url)
            return (
              <Attachment key={file.id} size="sm" className="max-w-56">
                {isImage ? (
                  <AttachmentMedia variant="image">
                    <img src={file.url} alt={name} />
                  </AttachmentMedia>
                ) : (
                  <AttachmentMedia variant="icon">
                    <AttachmentFileIcon mediaType={mediaType} name={name} />
                  </AttachmentMedia>
                )}
                <AttachmentContent>
                  <AttachmentTitle>{name}</AttachmentTitle>
                  <AttachmentDescription>
                    {formatAttachmentType(mediaType, name)}
                  </AttachmentDescription>
                </AttachmentContent>
                <AttachmentActions>
                  <AttachmentAction
                    aria-label={`Remover ${name}`}
                    title="Remover anexo"
                    disabled={disabled}
                    onClick={() => attachments.remove(file.id)}
                  >
                    <X />
                  </AttachmentAction>
                </AttachmentActions>
              </Attachment>
            )
          })}
        </AttachmentGroup>
      )}
    </PromptInputHeader>
  )
}

function AttachFilesButton({ disabled }: { disabled?: boolean }) {
  const attachments = usePromptInputAttachments()
  return (
    <PromptInputButton
      disabled={disabled}
      onClick={attachments.openFileDialog}
      aria-label="Anexar arquivos ou imagens"
      tooltip={{ content: 'Anexar arquivos ou imagens (ou cole com Ctrl+V)' }}
    >
      <Paperclip />
    </PromptInputButton>
  )
}

function ComposerSubmitControl({
  value,
  running,
  allowQueue,
  queueMode,
  submitting,
  submitDisabled,
  submitLabel,
  onStop,
}: {
  value: string
  running: boolean
  allowQueue: boolean
  queueMode: boolean
  submitting: boolean
  submitDisabled: boolean
  submitLabel: string
  onStop?: () => void
}) {
  const attachments = usePromptInputAttachments()
  const hasPayload = Boolean(value.trim()) || attachments.files.length > 0
  const canSubmit = !submitting && !submitDisabled && hasPayload && (!running || allowQueue)

  if (running && allowQueue) {
    return (
      <>
        <PromptInputButton
          variant="outline"
          onClick={onStop}
          aria-label="Cancelar"
          tooltip={{ content: 'Cancelar turno atual' }}
        >
          <Square />
        </PromptInputButton>
        <PromptInputSubmit
          status={submitting ? 'submitted' : 'ready'}
          disabled={!canSubmit}
          aria-label={submitLabel}
          title={submitLabel}
        >
          {submitting ? undefined : <ListPlus />}
        </PromptInputSubmit>
      </>
    )
  }

  return (
    <PromptInputSubmit
      status={running ? 'streaming' : submitting ? 'submitted' : 'ready'}
      onStop={onStop}
      disabled={!running && !canSubmit}
      aria-label={running ? 'Cancelar' : submitLabel}
      title={running ? 'Cancelar' : submitLabel}
    >
      {!running && !submitting && queueMode ? <ListPlus /> : undefined}
    </PromptInputSubmit>
  )
}

/**
 * Composable chat prompt box built on `@ai-elements/prompt-input` with attachments,
 * clipboard paste, drag & drop, inline model selector and permission selector.
 */
export function PromptComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  placeholder,
  ariaLabel,
  providers,
  modelValue,
  onModelChange,
  scopedProvider,
  extraModels,
  modelDisabled,
  autonomy,
  onAutonomyChange,
  autonomyDisabled,
  running = false,
  allowQueue = false,
  queueMode = false,
  autoSubmitSpeech = false,
  submitting = false,
  submitDisabled = false,
  submitLabel = 'Enviar',
  quotedText,
  onClearQuote,
  focusTrigger,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: (attachments: AttachmentInput[]) => void | Promise<void>
  onStop?: () => void
  placeholder: string
  ariaLabel: string
  providers: ProviderInfo[]
  modelValue: ModelSelection | null
  onModelChange: (selection: ModelSelection) => void
  scopedProvider?: Provider
  extraModels?: ModelOption[]
  modelDisabled?: boolean
  autonomy?: Autonomy
  onAutonomyChange?: (autonomy: Autonomy) => void
  autonomyDisabled?: boolean
  running?: boolean
  allowQueue?: boolean
  queueMode?: boolean
  autoSubmitSpeech?: boolean
  submitting?: boolean
  submitDisabled?: boolean
  submitLabel?: string
  quotedText?: string | null
  onClearQuote?: () => void
  focusTrigger?: number
}) {
  const [dragging, setDragging] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const valueRef = useRef(value)
  valueRef.current = value
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const autoSubmitSpeechRef = useRef(autoSubmitSpeech)
  autoSubmitSpeechRef.current = autoSubmitSpeech
  const inputBlocked = (running && !allowQueue) || submitting

  useEffect(() => {
    if (!focusTrigger) return
    const frameId = requestAnimationFrame(() => {
      textareaRef.current?.focus()
    })
    return () => cancelAnimationFrame(frameId)
  }, [focusTrigger])

  const handleTranscript = useCallback((transcript: string) => {
    const textarea = textareaRef.current
    const { next, cursor } = insertDictatedText(
      valueRef.current,
      transcript,
      textarea?.selectionStart,
      textarea?.selectionEnd,
    )
    onChangeRef.current(next)
    requestAnimationFrame(() => {
      const target = textareaRef.current
      if (!target) return
      target.focus()
      target.setSelectionRange(cursor, cursor)
      if (autoSubmitSpeechRef.current && next.trim()) {
        target.form?.requestSubmit()
      }
    })
  }, [])

  const dictation = useVoiceDictation({ onTranscript: handleTranscript })
  const isRecording = dictation.status === 'recording'
  const isTranscribing = dictation.status === 'transcribing'
  const isDictationBusy = isRecording || isTranscribing

  async function handleSubmit(message: PromptInputMessage) {
    let attachments: AttachmentInput[]
    try {
      attachments = resolveSubmittedAttachments(message.files)
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Não foi possível ler um ou mais anexos. Tente anexá-los novamente.',
      )
      throw error
    }

    if (
      (running && !allowQueue) ||
      submitting ||
      submitDisabled ||
      (!value.trim() && attachments.length === 0)
    ) {
      throw new Error('Envio indisponível no momento.')
    }

    await onSubmit(attachments)
  }

  return (
    <PromptInput
      multiple
      maxFiles={MAX_FILES}
      maxFileSize={MAX_FILE_SIZE}
      className={cn(dragging && 'rounded-lg ring-2 ring-ring/60')}
      onDragOver={(event) => {
        if (event.dataTransfer?.types?.includes('Files')) {
          setDragging(true)
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false)
        }
      }}
      onDrop={() => setDragging(false)}
      onError={(err) => {
        if (err.code === 'max_file_size') {
          toast.error('Arquivo muito grande. O limite é de 15 MB por arquivo.')
        } else if (err.code === 'max_files') {
          toast.error(`Você pode anexar no máximo ${MAX_FILES} arquivos por mensagem.`)
        } else {
          toast.error('Não foi possível adicionar este arquivo.')
        }
      }}
      onSubmit={handleSubmit}
    >
      <ComposerHeaderBar
        quotedText={quotedText}
        onClearQuote={onClearQuote}
        disabled={inputBlocked}
      />
      <PromptInputBody>
        <PromptInputTextarea
          ref={textareaRef}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (isRecording && e.key === 'Escape') {
              e.preventDefault()
              dictation.cancel()
              return
            }
            if (((running && !allowQueue) || isDictationBusy) && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
            }
          }}
        />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools>
          <AttachFilesButton disabled={inputBlocked || isDictationBusy} />
          <ModelSelector
            providers={providers}
            scopedProvider={scopedProvider}
            extraModels={extraModels}
            value={modelValue}
            onChange={onModelChange}
            disabled={modelDisabled || isDictationBusy}
            size="sm"
            className="min-w-0 max-w-72 border-transparent bg-transparent shadow-none hover:bg-muted/60 dark:bg-transparent dark:hover:bg-muted/60"
          />
          {autonomy && onAutonomyChange && (
            <PermissionSelector
              value={autonomy}
              onChange={onAutonomyChange}
              disabled={autonomyDisabled || isDictationBusy}
              size="sm"
              className="border-transparent bg-transparent shadow-none hover:bg-muted/60 dark:bg-transparent dark:hover:bg-muted/60"
            />
          )}
        </PromptInputTools>
        <div className="flex items-center gap-1.5">
          {isRecording ? (
            <>
              <Badge variant="secondary" className="h-7 gap-2 px-2.5 font-normal">
                <span className="size-2 animate-pulse rounded-full bg-destructive" aria-hidden />
                <span className="flex h-3.5 items-center gap-0.5" aria-hidden>
                  {dictation.levels.map((level, index) => (
                    <span
                      key={index}
                      className="w-0.5 rounded-full bg-foreground/75 transition-[height] duration-75"
                      style={{ height: `${Math.max(3, Math.round(level * 14))}px` }}
                    />
                  ))}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {formatRecordingTime(dictation.elapsedSeconds)}
                </span>
              </Badge>
              <PromptInputButton
                variant="ghost"
                onClick={dictation.cancel}
                aria-label="Cancelar gravação"
                tooltip={{ content: 'Cancelar gravação (Esc)' }}
              >
                <X />
              </PromptInputButton>
              <PromptInputButton
                variant="default"
                onClick={dictation.stop}
                aria-label="Concluir e transcrever"
                tooltip={{ content: 'Concluir e transcrever' }}
              >
                <Check />
              </PromptInputButton>
            </>
          ) : (
            <>
              {isTranscribing ? (
                <Badge variant="secondary" className="h-7 gap-1.5 px-2.5 text-xs font-normal">
                  <Spinner />
                  <span>{dictation.statusText}</span>
                </Badge>
              ) : (
                dictation.supported && (
                  <PromptInputButton
                    disabled={inputBlocked}
                    onClick={() => void dictation.start()}
                    aria-label="Ditar por voz"
                    tooltip={{ content: 'Ditar por voz' }}
                  >
                    <Mic />
                  </PromptInputButton>
                )
              )}
              <ComposerSubmitControl
                value={value}
                running={running}
                allowQueue={allowQueue}
                queueMode={queueMode}
                submitting={submitting}
                submitDisabled={submitDisabled || isTranscribing}
                submitLabel={submitLabel}
                onStop={onStop}
              />
            </>
          )}
        </div>
      </PromptInputFooter>
    </PromptInput>
  )
}
