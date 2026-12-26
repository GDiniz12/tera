import { useMemo, useState } from 'react'
import { CheckCheck, FileDiff, Maximize2, ShieldAlert, Terminal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DiffViewer, type DiffViewMode } from './diff-viewer'
import { buildParsedDiffFiles } from '../../../shared/diff'
import type { Approval, ApprovalOption } from '../../../shared/types'

function approvalOptionVariant(
  option: ApprovalOption,
  index: number,
  options: ApprovalOption[],
): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (option.kind === 'allow_once') return 'default'
  if (option.kind === 'allow_always') return 'secondary'
  if (option.kind === 'deny') return 'destructive'
  if (option.kind === 'cancel') return 'outline'
  const lower = option.label.toLowerCase()
  if (/neg|recus|cancel|rejeit|deny|reject|abort|block/.test(lower)) return 'destructive'
  const firstPrimaryIndex = options.findIndex(
    (item) => !/neg|recus|cancel|rejeit|deny|reject|abort|block/.test(item.label.toLowerCase()),
  )
  return index === firstPrimaryIndex ? 'default' : 'outline'
}

export function ApprovalCard({
  approval,
  onSelectOption,
}: {
  approval: Approval
  onSelectOption: (optionId: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [viewMode, setViewMode] = useState<DiffViewMode>('unified')

  const parsedFiles = useMemo(
    () => (approval.diffs?.length ? buildParsedDiffFiles(approval.diffs) : []),
    [approval.diffs],
  )
  const hasDiffs = parsedFiles.length > 0
  const isCommand = approval.kind === 'command'

  const HeaderIcon = hasDiffs ? FileDiff : isCommand ? Terminal : ShieldAlert
  const kindLabel = hasDiffs
    ? 'Edição de código'
    : isCommand
      ? 'Comando'
      : 'Permissão necessária'

  function handleChoose(optionId: string) {
    setExpanded(false)
    onSelectOption(optionId)
  }

  return (
    <>
      <Card className="gap-3 border-primary/40 py-3 shadow-sm">
        <CardHeader className="flex flex-row items-start justify-between gap-2 px-4 py-0">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex min-w-0 items-center gap-2">
              <HeaderIcon className="size-4 shrink-0 text-primary" />
              <CardTitle className="truncate text-sm">{approval.title}</CardTitle>
            </div>
            {hasDiffs && approval.detail && (
              <CardDescription className="line-clamp-2 text-xs">{approval.detail}</CardDescription>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge variant="secondary">{kindLabel}</Badge>
            {hasDiffs && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  setViewMode('split')
                  setExpanded(true)
                }}
              >
                <Maximize2 data-icon="inline-start" />
                Tela cheia
              </Button>
            )}
          </div>
        </CardHeader>

        {hasDiffs ? (
          <CardContent className="px-4 py-0">
            <div className="max-h-72 overflow-y-auto pr-1">
              <DiffViewer
                files={parsedFiles}
                mode={viewMode}
                onModeChange={setViewMode}
                compact
              />
            </div>
          </CardContent>
        ) : (
          approval.detail && (
            <CardContent className="px-4 py-0">
              <CodeBlock size="sm">
                <CodeBlockContent wrap className="max-h-28">
                  {approval.detail}
                </CodeBlockContent>
              </CodeBlock>
            </CardContent>
          )
        )}

        <CardFooter className="flex flex-wrap items-center justify-between gap-2 px-4 py-0">
          <div className="flex flex-wrap gap-2">
            {approval.options.map((option, index) => (
              <Button
                key={option.id}
                size="sm"
                variant={approvalOptionVariant(option, index, approval.options)}
                onClick={() => handleChoose(option.id)}
              >
                {option.kind === 'allow_always' && <CheckCheck data-icon="inline-start" />}
                {option.label}
              </Button>
            ))}
          </div>
          {hasDiffs && (
            <span className="text-[11px] text-muted-foreground">
              Revise o que será retirado (−) e o que é proposto (+) antes de aprovar.
            </span>
          )}
        </CardFooter>
      </Card>

      {hasDiffs && (
        <Dialog open={expanded} onOpenChange={setExpanded}>
          <DialogContent className="flex max-h-[88vh] flex-col gap-3 sm:max-w-5xl">
            <DialogHeader className="shrink-0">
              <DialogTitle className="flex items-center gap-2">
                <FileDiff className="size-4 text-primary" />
                {approval.title}
              </DialogTitle>
              <DialogDescription>
                {approval.detail ||
                  'Compare o código atual (retirado em vermelho) com o código proposto pelo agente (em verde) antes de aprovar.'}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
              <DiffViewer
                files={parsedFiles}
                mode={viewMode}
                onModeChange={setViewMode}
              />
            </div>
            <DialogFooter className="shrink-0 sm:justify-between">
              <span className="self-center text-xs text-muted-foreground">
                Nenhuma alteração será aplicada até você autorizar.
              </span>
              <div className="flex flex-wrap gap-2">
                {approval.options.map((option, index) => (
                  <Button
                    key={option.id}
                    size="sm"
                    variant={approvalOptionVariant(option, index, approval.options)}
                    onClick={() => handleChoose(option.id)}
                  >
                    {option.kind === 'allow_always' && <CheckCheck data-icon="inline-start" />}
                    {option.label}
                  </Button>
                ))}
              </div>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
