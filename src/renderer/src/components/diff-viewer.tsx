import { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  FileCode2,
  FileMinus2,
  FilePlus2,
  Rows3,
} from 'lucide-react'
import { cn } from 'cn'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  buildSplitRows,
  type DiffLine,
  type DiffSpan,
  type ParsedDiffFile,
} from '../../../shared/diff'

export type DiffViewMode = 'unified' | 'split'

function splitPathParts(filePath: string): { dir: string; name: string } {
  const normalized = filePath.replace(/\\/g, '/')
  const idx = normalized.lastIndexOf('/')
  if (idx === -1) return { dir: '', name: normalized }
  return { dir: normalized.slice(0, idx + 1), name: normalized.slice(idx + 1) }
}

function changeTypeLabel(changeType: ParsedDiffFile['changeType']): string {
  if (changeType === 'create') return 'Novo arquivo'
  if (changeType === 'delete') return 'Excluído'
  return 'Modificado'
}

function DiffStatBars({ additions, deletions }: { additions: number; deletions: number }) {
  const total = additions + deletions
  if (total === 0) return null
  const slots = 5
  const addedSlots =
    additions === 0 ? 0 : deletions === 0 ? slots : Math.max(1, Math.round((additions / total) * slots))
  const removedSlots = Math.min(slots - addedSlots, deletions > 0 ? Math.max(1, slots - addedSlots) : 0)
  const neutralSlots = Math.max(0, slots - addedSlots - removedSlots)

  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-hidden="true"
      title={`+${additions} propostas, -${deletions} retiradas`}
    >
      {Array.from({ length: addedSlots }).map((_, i) => (
        <span key={`a-${i}`} className="size-1.5 rounded-[1px] bg-diff-added-fg" />
      ))}
      {Array.from({ length: removedSlots }).map((_, i) => (
        <span key={`r-${i}`} className="size-1.5 rounded-[1px] bg-diff-removed-fg" />
      ))}
      {Array.from({ length: neutralSlots }).map((_, i) => (
        <span key={`n-${i}`} className="size-1.5 rounded-[1px] bg-muted-foreground/30" />
      ))}
    </span>
  )
}

function LineSpans({
  content,
  spans,
  kind,
}: {
  content: string
  spans?: DiffSpan[]
  kind: DiffLine['kind']
}) {
  if (!spans || spans.length === 0) {
    return <>{content || ' '}</>
  }
  const highlightClass =
    kind === 'added'
      ? 'rounded-[2px] bg-diff-added-highlight'
      : kind === 'removed'
        ? 'rounded-[2px] bg-diff-removed-highlight'
        : ''
  return (
    <>
      {spans.map((span, idx) =>
        span.changed ? (
          <mark key={idx} className={cn('bg-transparent text-inherit', highlightClass)}>
            {span.text}
          </mark>
        ) : (
          <span key={idx}>{span.text}</span>
        ),
      )}
    </>
  )
}

function UnifiedDiffTable({ file }: { file: ParsedDiffFile }) {
  if (file.hunks.length === 0) {
    return (
      <div className="px-3 py-3 text-xs text-muted-foreground">
        Nenhuma alteração de conteúdo detectada neste arquivo.
      </div>
    )
  }

  return (
    <div className="overflow-x-auto font-mono text-xs leading-5">
      <table className="w-full border-collapse">
        <tbody>
          {file.hunks.map((hunk, hunkIdx) => (
            <HunkUnifiedRows key={`${hunk.header}-${hunkIdx}`} hunk={hunk} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function HunkUnifiedRows({ hunk }: { hunk: ParsedDiffFile['hunks'][number] }) {
  return (
    <>
      <tr className="bg-diff-hunk-bg text-diff-hunk-fg">
        <td className="w-10 select-none border-r border-border/40 px-2 py-0.5 text-right text-[11px]">
          …
        </td>
        <td className="w-10 select-none border-r border-border/40 px-2 py-0.5 text-right text-[11px]">
          …
        </td>
        <td className="w-5 select-none px-1 py-0.5 text-center text-[11px]" />
        <td className="px-2 py-0.5 text-[11px]">{hunk.header}</td>
      </tr>
      {hunk.lines.map((line, lineIdx) => {
        const isAdded = line.kind === 'added'
        const isRemoved = line.kind === 'removed'
        return (
          <tr
            key={lineIdx}
            className={cn(
              isAdded && 'bg-diff-added-bg',
              isRemoved && 'bg-diff-removed-bg',
            )}
          >
            <td
              className={cn(
                'w-10 select-none border-r border-border/40 px-2 py-0.5 text-right text-[11px] text-muted-foreground/70 align-top',
                isAdded && 'bg-diff-added-gutter',
                isRemoved && 'bg-diff-removed-gutter text-diff-removed-fg',
              )}
            >
              {line.oldLine ?? ''}
            </td>
            <td
              className={cn(
                'w-10 select-none border-r border-border/40 px-2 py-0.5 text-right text-[11px] text-muted-foreground/70 align-top',
                isAdded && 'bg-diff-added-gutter text-diff-added-fg',
                isRemoved && 'bg-diff-removed-gutter',
              )}
            >
              {line.newLine ?? ''}
            </td>
            <td
              className={cn(
                'w-5 select-none px-1 py-0.5 text-center font-semibold align-top',
                isAdded && 'text-diff-added-fg',
                isRemoved && 'text-diff-removed-fg',
              )}
            >
              {isAdded ? '+' : isRemoved ? '−' : ' '}
            </td>
            <td className="whitespace-pre-wrap break-all px-2 py-0.5 text-foreground align-top">
              <LineSpans content={line.content} spans={line.spans} kind={line.kind} />
            </td>
          </tr>
        )
      })}
    </>
  )
}

function SplitDiffTable({ file }: { file: ParsedDiffFile }) {
  if (file.hunks.length === 0) {
    return (
      <div className="px-3 py-3 text-xs text-muted-foreground">
        Nenhuma alteração de conteúdo detectada neste arquivo.
      </div>
    )
  }

  return (
    <div className="overflow-x-auto font-mono text-xs leading-5">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="border-b bg-muted/40 font-sans text-[11px] font-medium">
            <th
              colSpan={3}
              className="w-1/2 border-r border-border px-2.5 py-1.5 text-left text-diff-removed-fg"
            >
              − Retirado (atual)
            </th>
            <th colSpan={3} className="w-1/2 px-2.5 py-1.5 text-left text-diff-added-fg">
              + Proposto (novo)
            </th>
          </tr>
        </thead>
        <tbody>
          {file.hunks.map((hunk, hunkIdx) => {
            const rows = buildSplitRows(hunk)
            return (
              <HunkSplitRows key={`${hunk.header}-${hunkIdx}`} header={hunk.header} rows={rows} />
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function HunkSplitRows({
  header,
  rows,
}: {
  header: string
  rows: ReturnType<typeof buildSplitRows>
}) {
  return (
    <>
      <tr className="bg-diff-hunk-bg text-diff-hunk-fg">
        <td colSpan={6} className="px-2.5 py-0.5 text-[11px]">
          {header}
        </td>
      </tr>
      {rows.map((row, idx) => {
        const left = row.left
        const right = row.right
        const leftRemoved = left?.kind === 'removed'
        const rightAdded = right?.kind === 'added'
        return (
          <tr key={idx}>
            <td
              className={cn(
                'w-9 select-none border-r border-border/40 px-1.5 py-0.5 text-right text-[11px] text-muted-foreground/70 align-top',
                !left && 'bg-muted/25',
                leftRemoved && 'bg-diff-removed-gutter text-diff-removed-fg',
              )}
            >
              {left?.oldLine ?? ''}
            </td>
            <td
              className={cn(
                'w-4 select-none px-0.5 py-0.5 text-center font-semibold align-top',
                !left && 'bg-muted/25',
                leftRemoved && 'bg-diff-removed-bg text-diff-removed-fg',
              )}
            >
              {leftRemoved ? '−' : ' '}
            </td>
            <td
              className={cn(
                'border-r border-border px-2 py-0.5 whitespace-pre-wrap break-all text-foreground align-top',
                !left && 'bg-muted/25',
                leftRemoved && 'bg-diff-removed-bg',
              )}
            >
              {left ? <LineSpans content={left.content} spans={left.spans} kind={left.kind} /> : ' '}
            </td>
            <td
              className={cn(
                'w-9 select-none border-r border-border/40 px-1.5 py-0.5 text-right text-[11px] text-muted-foreground/70 align-top',
                !right && 'bg-muted/25',
                rightAdded && 'bg-diff-added-gutter text-diff-added-fg',
              )}
            >
              {right?.newLine ?? ''}
            </td>
            <td
              className={cn(
                'w-4 select-none px-0.5 py-0.5 text-center font-semibold align-top',
                !right && 'bg-muted/25',
                rightAdded && 'bg-diff-added-bg text-diff-added-fg',
              )}
            >
              {rightAdded ? '+' : ' '}
            </td>
            <td
              className={cn(
                'px-2 py-0.5 whitespace-pre-wrap break-all text-foreground align-top',
                !right && 'bg-muted/25',
                rightAdded && 'bg-diff-added-bg',
              )}
            >
              {right ? (
                <LineSpans content={right.content} spans={right.spans} kind={right.kind} />
              ) : (
                ' '
              )}
            </td>
          </tr>
        )
      })}
    </>
  )
}

function FileDiffCard({
  file,
  mode,
  defaultOpen,
}: {
  file: ParsedDiffFile
  mode: DiffViewMode
  defaultOpen: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const { dir, name } = splitPathParts(file.path)
  const FileIcon =
    file.changeType === 'create'
      ? FilePlus2
      : file.changeType === 'delete'
        ? FileMinus2
        : FileCode2

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="overflow-hidden rounded-lg border bg-background"
    >
      <div className="flex items-center justify-between gap-2 bg-muted/40 px-2.5 py-1.5">
        <CollapsibleTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="min-w-0 flex-1 justify-start gap-1.5 px-1 font-mono text-xs"
          >
            {open ? <ChevronDown /> : <ChevronRight />}
            <FileIcon />
            <span className="truncate">
              {dir && <span className="text-muted-foreground">{dir}</span>}
              <span className="font-medium text-foreground">{name}</span>
            </span>
          </Button>
        </CollapsibleTrigger>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
            {changeTypeLabel(file.changeType)}
          </Badge>
          {file.deletions > 0 && (
            <Badge
              variant="outline"
              className="h-5 border-transparent bg-diff-removed-bg px-1.5 font-mono text-[10px] text-diff-removed-fg"
            >
              −{file.deletions}
            </Badge>
          )}
          {file.additions > 0 && (
            <Badge
              variant="outline"
              className="h-5 border-transparent bg-diff-added-bg px-1.5 font-mono text-[10px] text-diff-added-fg"
            >
              +{file.additions}
            </Badge>
          )}
          <DiffStatBars additions={file.additions} deletions={file.deletions} />
        </div>
      </div>
      <CollapsibleContent>
        <Separator />
        {mode === 'split' ? <SplitDiffTable file={file} /> : <UnifiedDiffTable file={file} />}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function DiffViewer({
  files,
  untracked = [],
  mode: controlledMode,
  onModeChange,
  defaultMode = 'unified',
  compact = false,
  className,
}: {
  files: ParsedDiffFile[]
  untracked?: string[]
  mode?: DiffViewMode
  onModeChange?: (mode: DiffViewMode) => void
  defaultMode?: DiffViewMode
  compact?: boolean
  className?: string
}) {
  const [internalMode, setInternalMode] = useState<DiffViewMode>(defaultMode)
  const mode = controlledMode ?? internalMode
  const setMode = onModeChange ?? setInternalMode

  const totals = useMemo(() => {
    let additions = 0
    let deletions = 0
    for (const file of files) {
      additions += file.additions
      deletions += file.deletions
    }
    return { additions, deletions }
  }, [files])

  const fileCountLabel =
    files.length === 1 ? '1 arquivo alterado' : `${files.length} arquivos alterados`

  return (
    <div className={cn('flex min-h-0 flex-col gap-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-foreground">{fileCountLabel}</span>
          {totals.deletions > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-diff-removed-bg px-1.5 py-0.5 font-mono text-[11px] text-diff-removed-fg">
              −{totals.deletions} {compact ? '' : 'retiradas'}
            </span>
          )}
          {totals.additions > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-diff-added-bg px-1.5 py-0.5 font-mono text-[11px] text-diff-added-fg">
              +{totals.additions} {compact ? '' : 'propostas'}
            </span>
          )}
          {!compact && (
            <span className="hidden text-muted-foreground sm:inline">
              · Vermelho = retirado · Verde = proposto
            </span>
          )}
        </div>
        <Tabs value={mode} onValueChange={(v) => setMode(v as DiffViewMode)}>
          <TabsList className="h-7">
            <TabsTrigger value="unified" className="gap-1 px-2 py-0.5 text-xs">
              <Rows3 className="size-3.5" />
              Unificado
            </TabsTrigger>
            <TabsTrigger value="split" className="gap-1 px-2 py-0.5 text-xs">
              <Columns2 className="size-3.5" />
              Lado a lado
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <div className="flex flex-col gap-2">
        {files.map((file, index) => (
          <FileDiffCard
            key={`${file.path}-${index}`}
            file={file}
            mode={mode}
            defaultOpen={index < 5}
          />
        ))}
      </div>

      {untracked.length > 0 && (
        <div className="rounded-lg border bg-muted/20 p-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground">
            <FilePlus2 className="size-3.5 text-diff-added-fg" />
            Arquivos novos (não rastreados)
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
              {untracked.length}
            </Badge>
          </div>
          <ul className="flex flex-col gap-1 font-mono text-xs text-muted-foreground">
            {untracked.map((item) => (
              <li key={item} className="truncate">
                + {item}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
