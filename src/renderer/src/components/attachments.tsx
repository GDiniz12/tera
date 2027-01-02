import { useEffect, useState } from 'react'
import {
  ExternalLink,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  File as FileIcon,
} from 'lucide-react'
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { reportError } from './common'
import type { RunAttachment } from '../../../shared/types'

const previewCache = new Map<string, string>()

export function isPreviewableImage(mediaType: string): boolean {
  const mime = mediaType.toLowerCase().split(';')[0].trim()
  return mime.startsWith('image/') && mime !== 'image/svg+xml'
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatAttachmentType(mediaType: string, name: string): string {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toUpperCase() : ''
  if (ext && ext.length <= 6) return ext
  const mime = mediaType.toLowerCase().split(';')[0].trim()
  if (mime.startsWith('image/')) return mime.slice(6).toUpperCase()
  if (mime === 'application/pdf') return 'PDF'
  if (mime.startsWith('text/')) return 'Texto'
  return 'Arquivo'
}

export function AttachmentFileIcon({ mediaType, name }: { mediaType: string; name: string }) {
  const mime = mediaType.toLowerCase()
  const lowerName = name.toLowerCase()
  if (mime.startsWith('image/')) return <FileImage />
  if (
    mime.includes('spreadsheet') ||
    mime.includes('csv') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls')
  ) {
    return <FileSpreadsheet />
  }
  if (
    mime.includes('json') ||
    mime.includes('javascript') ||
    mime.includes('typescript') ||
    mime.includes('xml') ||
    /\.(ts|tsx|js|jsx|py|rs|go|java|c|cpp|h|css|html|json|yaml|yml|toml|sh|ps1|sql)$/.test(lowerName)
  ) {
    return <FileCode2 />
  }
  if (mime.includes('pdf') || mime.startsWith('text/') || /\.(md|txt|pdf|doc|docx)$/.test(lowerName)) {
    return <FileText />
  }
  return <FileIcon />
}

function useAttachmentDataUrl(runId: string, attachment: RunAttachment, enabled: boolean) {
  const cacheKey = `${runId}:${attachment.id}`
  const [dataUrl, setDataUrl] = useState<string | null>(() =>
    enabled ? (previewCache.get(cacheKey) ?? null) : null,
  )
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const cached = previewCache.get(cacheKey)
    if (cached) {
      setDataUrl(cached)
      setFailed(false)
      return
    }
    setDataUrl(null)
    setFailed(false)
    let active = true
    void window.tera
      .call('readAttachment', { runId, attachmentId: attachment.id })
      .then((result) => {
        previewCache.set(cacheKey, result.dataUrl)
        if (active) setDataUrl(result.dataUrl)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [attachment.id, cacheKey, enabled, runId])

  return { dataUrl, failed }
}

function RunImageAttachmentCard({
  runId,
  attachment,
  onPreview,
}: {
  runId: string
  attachment: RunAttachment
  onPreview: (attachment: RunAttachment, dataUrl: string) => void
}) {
  const { dataUrl, failed } = useAttachmentDataUrl(runId, attachment, true)

  function openExternal() {
    void window.tera.call('openAttachment', { runId, attachmentId: attachment.id }).catch(reportError)
  }

  return (
    <Attachment
      orientation="vertical"
      size="default"
      state={failed ? 'error' : !dataUrl ? 'processing' : 'done'}
      title={attachment.name}
      className={cn(failed ? 'w-44' : 'w-44 p-1.5')}
    >
      <AttachmentTrigger
        aria-label={`Visualizar ${attachment.name}`}
        onClick={() => {
          if (dataUrl) {
            onPreview(attachment, dataUrl)
          } else {
            openExternal()
          }
        }}
      />
      <AttachmentMedia variant="image">
        {dataUrl ? (
          <img src={dataUrl} alt={attachment.name} />
        ) : failed ? (
          <FileImage />
        ) : (
          <Spinner />
        )}
      </AttachmentMedia>
      {failed ? (
        <AttachmentContent>
          <AttachmentTitle>{attachment.name}</AttachmentTitle>
          <AttachmentDescription>Imagem indisponível</AttachmentDescription>
        </AttachmentContent>
      ) : null}
      <AttachmentActions className="opacity-0 transition-opacity group-hover/attachment:opacity-100 group-focus-within/attachment:opacity-100">
        <AttachmentAction
          variant="secondary"
          aria-label={`Abrir ${attachment.name} no sistema`}
          title="Abrir no sistema"
          onClick={(event) => {
            event.stopPropagation()
            openExternal()
          }}
        >
          <ExternalLink />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}

function RunFileAttachmentCard({
  runId,
  attachment,
}: {
  runId: string
  attachment: RunAttachment
}) {
  function openExternal() {
    void window.tera.call('openAttachment', { runId, attachmentId: attachment.id }).catch(reportError)
  }

  const description = [
    formatAttachmentType(attachment.mediaType, attachment.name),
    formatFileSize(attachment.size),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Attachment size="sm" state="done" className="max-w-64">
      <AttachmentTrigger aria-label={`Abrir ${attachment.name}`} onClick={openExternal} />
      <AttachmentMedia variant="icon">
        <AttachmentFileIcon mediaType={attachment.mediaType} name={attachment.name} />
      </AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{attachment.name}</AttachmentTitle>
        <AttachmentDescription>{description}</AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction
          aria-label={`Abrir ${attachment.name} no sistema`}
          title="Abrir no sistema"
          onClick={(event) => {
            event.stopPropagation()
            openExternal()
          }}
        >
          <ExternalLink />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}

export function MessageAttachments({
  runId,
  attachments,
  align = 'end',
}: {
  runId: string
  attachments: RunAttachment[]
  align?: 'start' | 'end'
}) {
  const [preview, setPreview] = useState<{ attachment: RunAttachment; dataUrl: string } | null>(
    null,
  )

  if (!attachments.length) return null

  const imageAttachments = attachments.filter((item) => isPreviewableImage(item.mediaType))
  const fileAttachments = attachments.filter((item) => !isPreviewableImage(item.mediaType))

  return (
    <>
      <div
        data-slot="message-attachments"
        className={cn('flex w-full max-w-full flex-col gap-2', align === 'end' && 'items-end')}
      >
        {imageAttachments.length > 0 ? (
          <AttachmentGroup className={cn('max-w-full', align === 'end' && 'justify-end')}>
            {imageAttachments.map((attachment) => (
              <RunImageAttachmentCard
                key={attachment.id}
                runId={runId}
                attachment={attachment}
                onPreview={(item, dataUrl) => setPreview({ attachment: item, dataUrl })}
              />
            ))}
          </AttachmentGroup>
        ) : null}
        {fileAttachments.length > 0 ? (
          <AttachmentGroup className={cn('max-w-full', align === 'end' && 'justify-end')}>
            {fileAttachments.map((attachment) => (
              <RunFileAttachmentCard key={attachment.id} runId={runId} attachment={attachment} />
            ))}
          </AttachmentGroup>
        ) : null}
      </div>
      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate">{preview?.attachment.name ?? 'Imagem anexada'}</DialogTitle>
            <DialogDescription>
              {preview
                ? [
                    formatAttachmentType(preview.attachment.mediaType, preview.attachment.name),
                    formatFileSize(preview.attachment.size),
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : ''}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <div className="flex flex-col gap-3">
              <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-lg border bg-muted/30 p-2">
                <img
                  src={preview.dataUrl}
                  alt={preview.attachment.name}
                  className="max-h-[65vh] max-w-full rounded-md object-contain"
                />
              </div>
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void window.tera
                      .call('openAttachment', { runId, attachmentId: preview.attachment.id })
                      .catch(reportError)
                  }
                >
                  <ExternalLink data-icon="inline-start" />
                  Abrir no sistema
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
