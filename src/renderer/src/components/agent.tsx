import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Play, Code2, FolderOpen, GitBranch, RefreshCw, Bot, Terminal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Message, MessageContent, MessageHeader } from '@/components/ui/message'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import {
  MessageScrollerProvider,
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerButton,
  useMessageScroller,
} from '@/components/ui/message-scroller'
import {
  Trace,
  TraceLine,
  TraceIcon,
  TraceTitle,
  TraceDescription,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
} from '@/components/ui/trace'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Markdown } from './markdown'
import { groupRunEvents } from '../lib/chat-events'
import { Blank, RunBadge, activeRun, reportError } from './common'
import {
  ModelSelector,
  defaultModelSelection,
  isValidModelSelection,
  type ModelSelection,
} from './model-selector'
import { PermissionSelector } from './permission-selector'
import { PromptComposer } from './prompt-composer'
import { ApprovalCard } from './approval-card'
import { DiffViewer } from './diff-viewer'
import { parseUnifiedDiff } from '../../../shared/diff'
import type {
  Autonomy,
  Project,
  ProviderInfo,
  Run,
  RunDetails,
  RunEvent,
  Task,
} from '../../../shared/types'

export function StartRunDialog({
  project,
  task,
  providers,
  onStarted,
  close,
}: {
  project: Project
  task?: Task
  providers: ProviderInfo[]
  onStarted: (run: Run) => void
  close: () => void
}) {
  const formId = useId()
  const [selection, setSelection] = useState<ModelSelection | null>(() =>
    defaultModelSelection(providers),
  )
  const [autonomy, setAutonomy] = useState<Autonomy>('approve')
  const [prompt, setPrompt] = useState(task ? `Implemente a tarefa: ${task.title}` : '')
  const [git, setGit] = useState<{ ready: boolean; dirty: boolean; message: string }>()
  const [busy, setBusy] = useState(false)
  const effectiveSelection = isValidModelSelection(selection, providers)
    ? selection
    : defaultModelSelection(providers)
  useEffect(() => {
    void window.tera.call('gitStatus', { projectId: project.id }).then(setGit).catch(reportError)
  }, [project.id])
  async function start() {
    if (!effectiveSelection) return
    setBusy(true)
    try {
      const run = await window.tera.call('startRun', {
        projectId: project.id,
        taskId: task?.id,
        provider: effectiveSelection.provider,
        model: effectiveSelection.model,
        effort: effectiveSelection.effort,
        autonomy,
        prompt,
      })
      onStarted(run)
      close()
    } catch (error) {
      reportError(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card className="mx-auto my-6 w-full max-w-2xl">
      <CardHeader>
        <CardTitle>Nova execução</CardTitle>
        <CardDescription>O agente atuará diretamente na pasta do projeto.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel>Modelo</FieldLabel>
            <ModelSelector
              providers={providers}
              value={effectiveSelection}
              onChange={setSelection}
              className="w-full max-w-none"
            />
          </Field>
          <Field>
            <FieldLabel>Nível de permissão</FieldLabel>
            <PermissionSelector value={autonomy} onChange={setAutonomy} className="w-full" />
          </Field>
          {autonomy === 'autonomous' && (
            <Alert>
              <AlertTitle>Acesso completo</AlertTitle>
              <AlertDescription>
                A IA poderá editar arquivos e executar comandos no projeto sem pedir permissão.
              </AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor={`${formId}-run-prompt`}>O que o agente deve fazer?</FieldLabel>
            <Textarea
              id={`${formId}-run-prompt`}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={5}
              placeholder="Descreva o objetivo e como verificar o resultado…"
            />
          </Field>
          {effectiveSelection && !effectiveSelection.model && (
            <p className="text-xs text-muted-foreground">
              A CLI usará seu modelo padrão nesta sessão.
            </p>
          )}
          <Alert variant={git && !git.ready ? 'destructive' : 'default'}>
            <GitBranch />
            <AlertDescription>{git?.message ?? 'Verificando Git…'}</AlertDescription>
          </Alert>
          {!effectiveSelection && (
            <Alert variant="destructive">
              <AlertDescription>Conecte uma CLI disponível em Configurações.</AlertDescription>
            </Alert>
          )}
        </FieldGroup>
        <CardFooter>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancelar
          </Button>
          <Button
            onClick={() => void start()}
            disabled={busy || !git?.ready || !effectiveSelection || !prompt.trim()}
          >
            <Play data-icon="inline-start" />
            {busy ? 'Iniciando execução…' : 'Iniciar execução'}
          </Button>
        </CardFooter>
      </CardContent>
    </Card>
  )
}

function ScrollToEndOnTrigger({ trigger }: { trigger: number }) {
  const { scrollToEnd } = useMessageScroller()
  useEffect(() => {
    if (trigger > 0) {
      scrollToEnd({ behavior: 'smooth' })
    }
  }, [trigger, scrollToEnd])
  return null
}

function summarizeTrace(text: string) {
  const firstLine = text
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
  if (!firstLine) return 'Executando etapas…'
  return firstLine.length > 72 ? `${firstLine.slice(0, 72)}…` : firstLine
}

function ActivityTraceGroup({ events, isLive }: { events: RunEvent[]; isLive: boolean }) {
  const [open, setOpen] = useState(isLive)
  const prevLiveRef = useRef(isLive)

  useEffect(() => {
    if (prevLiveRef.current && !isLive) {
      setOpen(false)
    }
    prevLiveRef.current = isLive
  }, [isLive])

  const lastEvent = events[events.length - 1]
  const countLabel = events.length === 1 ? '1 etapa' : `${events.length} etapas`

  return (
    <Trace>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine status={isLive ? 'running' : undefined}>
            <TraceIcon>
              <Terminal />
            </TraceIcon>
            <TraceTitle>
              {isLive && lastEvent ? summarizeTrace(lastEvent.text) : 'Atividade do agente'}
            </TraceTitle>
            <TraceDescription>{countLabel}</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <Trace>
            {events.map((event) => (
              <CodeBlock key={event.id} size="sm">
                <CodeBlockContent wrap className="max-h-48">
                  {event.text}
                </CodeBlockContent>
              </CodeBlock>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

export function AgentChat({
  runId,
  providers,
  onCode,
  draft,
  onDraftChange,
}: {
  runId: string
  providers: ProviderInfo[]
  onCode: () => void
  draft?: string
  onDraftChange?: (value: string) => void
}) {
  const [details, setDetails] = useState<RunDetails>()
  const [localText, setLocalText] = useState('')
  const [diff, setDiff] = useState('')
  const [sending, setSending] = useState(false)
  const [sendTrigger, setSendTrigger] = useState(0)
  const [tab, setTab] = useState('chat')
  const text = draft ?? localText
  const setText = onDraftChange ?? setLocalText
  useEffect(() => {
    let alive = true
    const refresh = () =>
      window.tera
        .call('runDetails', { runId })
        .then((value) => {
          if (alive) setDetails(value)
        })
        .catch(reportError)
    void refresh()
    const off = window.tera.onChange((event) => {
      if (
        event.type === 'data' ||
        (event.type === 'run' && (!event.runId || event.runId === runId))
      )
        void refresh()
    })
    return () => {
      alive = false
      off()
    }
  }, [runId])
  async function send() {
    if (!text.trim()) return
    setSending(true)
    try {
      await window.tera.call('sendMessage', { runId, text })
      setText('')
      setSendTrigger((n) => n + 1)
    } catch (error) {
      reportError(error)
    } finally {
      setSending(false)
    }
  }
  async function refreshDiff() {
    try {
      setDiff(await window.tera.call('diff', { runId }))
    } catch (error) {
      reportError(error)
    }
  }
  const run = details?.run
  const events = details?.events
  const blocks = useMemo(
    () => (run && events ? groupRunEvents(events, activeRun(run)) : []),
    [events, run],
  )
  const parsedProjectDiff = useMemo(() => parseUnifiedDiff(diff), [diff])
  if (!details || !run)
    return <Blank title="Carregando execução" description="Recuperando histórico local…" />
  const { approvals } = details
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value)
          if (value === 'diff') void refreshDiff()
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
          <TabsList className="h-7">
            <TabsTrigger value="chat" className="gap-1.5 px-2 py-0.5 text-xs">
              Conversa
              {approvals.length > 0 && tab !== 'chat' && (
                <Badge variant="destructive" className="h-4 px-1 text-[10px]">
                  {approvals.length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="diff" className="px-2 py-0.5 text-xs">
              Alterações
            </TabsTrigger>
            <TabsTrigger value="info" className="px-2 py-0.5 text-xs">
              Sessão
            </TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-1.5">
            <RunBadge run={run} />
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Abrir código da execução"
              onClick={onCode}
            >
              <Code2 />
            </Button>
          </div>
        </div>
        <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1 overflow-hidden">
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <ScrollToEndOnTrigger trigger={sendTrigger} />
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-5">
                    {blocks.map((block) =>
                      block.type === 'trace-group' ? (
                        <MessageScrollerItem key={block.id} messageId={block.id}>
                          <ActivityTraceGroup events={block.events} isLive={block.isLive} />
                        </MessageScrollerItem>
                      ) : (
                        <MessageScrollerItem key={block.event.id} messageId={block.event.id}>
                          <Message align={block.event.kind === 'user' ? 'end' : 'start'}>
                            <MessageContent>
                              <MessageHeader>
                                {block.event.kind === 'user'
                                  ? 'Você'
                                  : block.event.kind === 'assistant'
                                    ? run.provider === 'codex'
                                      ? 'Codex'
                                      : 'Antigravity'
                                    : 'Tera'}
                              </MessageHeader>
                              <Bubble
                                variant={
                                  block.event.kind === 'error'
                                    ? 'destructive'
                                    : block.event.kind === 'user'
                                      ? 'secondary'
                                      : 'ghost'
                                }
                                className={
                                  block.event.kind === 'assistant' ? 'w-full max-w-full' : undefined
                                }
                              >
                                {block.event.kind === 'assistant' ? (
                                  <BubbleContent className="w-full">
                                    <Markdown content={block.event.text} />
                                  </BubbleContent>
                                ) : (
                                  <BubbleContent className="whitespace-pre-wrap break-words">
                                    {block.event.text}
                                  </BubbleContent>
                                )}
                              </Bubble>
                            </MessageContent>
                          </Message>
                        </MessageScrollerItem>
                      ),
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </div>
          {approvals.length > 0 && (
            <div className="mx-auto flex w-full max-w-4xl shrink-0 flex-col gap-2 px-4 pb-2">
              {approvals.map((approval) => (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  onSelectOption={(optionId) =>
                    void window.tera
                      .call('approve', {
                        runId,
                        approvalId: approval.id,
                        optionId,
                      })
                      .catch(reportError)
                  }
                />
              ))}
            </div>
          )}
          <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4 pt-1">
            <PromptComposer
              value={text}
              onChange={setText}
              onSubmit={send}
              onStop={() => void window.tera.call('cancelRun', { runId }).catch(reportError)}
              placeholder="Continue a conversa…"
              ariaLabel="Mensagem ao agente"
              providers={providers}
              scopedProvider={run.provider}
              extraModels={details.models}
              modelValue={{ provider: run.provider, model: run.model, effort: run.effort }}
              onModelChange={({ model, effort }) => {
                if (model)
                  void window.tera.call('setModel', { runId, model, effort }).catch(reportError)
              }}
              modelDisabled={activeRun(run)}
              autonomy={run.autonomy}
              onAutonomyChange={(next) =>
                void window.tera.call('setAutonomy', { runId, autonomy: next }).catch(reportError)
              }
              autonomyDisabled={activeRun(run)}
              running={activeRun(run)}
              submitting={sending}
              submitLabel={
                run.status === 'interrupted' || run.status === 'cancelled' ? 'Retomar' : 'Enviar'
              }
            />
          </div>
        </TabsContent>
        <TabsContent value="diff" className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {run.baseCommit ? 'Comparado ao commit inicial' : 'Alterações no projeto (Git)'}
            </span>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Atualizar diff"
              onClick={() => void refreshDiff()}
            >
              <RefreshCw />
            </Button>
          </div>
          {parsedProjectDiff.files.length > 0 || parsedProjectDiff.untracked.length > 0 ? (
            <DiffViewer files={parsedProjectDiff.files} untracked={parsedProjectDiff.untracked} />
          ) : (
            <Blank
              title="Sem alterações para exibir"
              description={diff || 'Nenhuma alteração detectada no projeto.'}
            />
          )}
        </TabsContent>
        <TabsContent value="info" className="overflow-auto p-4">
          <Card>
            <CardHeader>
              <CardTitle>Ambiente da execução</CardTitle>
              <CardDescription>O agente atua diretamente no diretório do projeto.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-xs">
              <div>
                <p className="text-muted-foreground">Branch</p>
                <p className="mt-1 break-all font-mono">{run.branch || 'Sem repositório Git'}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Diretório do projeto</p>
                <p className="mt-1 break-all font-mono">{run.worktree}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Commit inicial</p>
                <p className="mt-1 break-all font-mono">{run.baseCommit || '—'}</p>
              </div>
              <Field>
                <FieldLabel>Nível de permissão</FieldLabel>
                <PermissionSelector
                  value={run.autonomy}
                  onChange={(next) =>
                    void window.tera
                      .call('setAutonomy', { runId, autonomy: next })
                      .catch(reportError)
                  }
                  disabled={activeRun(run)}
                  className="w-full"
                />
              </Field>
              {run.allowedCommands && run.allowedCommands.length > 0 && (
                <Field>
                  <FieldLabel>Comandos permitidos nesta sessão</FieldLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {run.allowedCommands.map((pattern) => (
                      <Badge
                        key={pattern}
                        variant="secondary"
                        className="gap-1 font-mono text-[11px]"
                      >
                        <span>{pattern}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="size-4"
                          aria-label={`Remover permissão automática para ${pattern}`}
                          onClick={() =>
                            void window.tera
                              .call('removeAllowedCommand', { runId, pattern })
                              .catch(reportError)
                          }
                        >
                          <X />
                        </Button>
                      </Badge>
                    ))}
                  </div>
                </Field>
              )}
              <Field>
                <FieldLabel>Modelo da sessão</FieldLabel>
                <ModelSelector
                  providers={providers}
                  scopedProvider={run.provider}
                  extraModels={details.models}
                  value={{ provider: run.provider, model: run.model, effort: run.effort }}
                  onChange={({ model, effort }) => {
                    if (model)
                      void window.tera.call('setModel', { runId, model, effort }).catch(reportError)
                  }}
                  disabled={activeRun(run)}
                  className="w-full max-w-none"
                />
              </Field>
              <Button
                variant="outline"
                onClick={() => void window.tera.call('revealRun', { runId }).catch(reportError)}
              >
                <FolderOpen data-icon="inline-start" />
                Mostrar no Explorer
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}

export function RunsList({
  runs,
  selected,
  select,
  newRun,
}: {
  runs: Run[]
  selected?: string
  select: (id: string) => void
  newRun: () => void
}) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">
          Execuções <Badge variant="outline">{runs.length}</Badge>
        </h2>
        <Button size="icon-sm" variant="ghost" aria-label="Nova execução" onClick={newRun}>
          <Play />
        </Button>
      </div>
      <div className="flex flex-col gap-2 overflow-auto">
        {runs.map((run) => (
          <Button
            key={run.id}
            variant={run.id === selected ? 'secondary' : 'ghost'}
            className="h-auto justify-start p-3"
            onClick={() => select(run.id)}
          >
            <Bot data-icon="inline-start" />
            <span className="flex min-w-0 flex-1 flex-col items-start gap-2">
              <span className="max-w-full truncate">{run.title}</span>
              <RunBadge run={run} />
            </span>
          </Button>
        ))}
        {!runs.length && (
          <p className="py-6 text-sm text-muted-foreground">Suas execuções aparecerão aqui.</p>
        )}
      </div>
    </div>
  )
}
