import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Play,
  Clock,
  Code2,
  CornerDownRight,
  FolderOpen,
  GitBranch,
  ListOrdered,
  Pause,
  RefreshCw,
  Bot,
  Terminal,
  X,
} from 'lucide-react'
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
import { Message, MessageContent, MessageFooter, MessageHeader } from '@/components/ui/message'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import { CopyButton } from './copy-button'
import { Markdown } from './markdown'
import { SelectionQuoteToolbar } from './selection-quote'
import { groupRunEvents } from '../lib/chat-events'
import {
  formatDuration,
  formatMessageTime,
  resolveTurnTimings,
  turnStatusLabel,
  type ResolvedTurnTiming,
  type TurnTimingResolution,
} from '../lib/chat-timing'
import { markdownToPlainText } from '../lib/plain-text'
import { formatQuotedPrompt, parseQuotedMessage } from '../lib/selection-quote'
import { Blank, ProviderLogo, RunBadge, activeRun, reportError } from './common'
import {
  ModelSelector,
  defaultModelSelection,
  isValidModelSelection,
  type ModelSelection,
} from './model-selector'
import { PermissionSelector } from './permission-selector'
import { PromptComposer } from './prompt-composer'
import { PromptQueue } from './prompt-queue'
import { MessageAttachments } from './attachments'
import { ApprovalCard } from './approval-card'
import { QuestionCard } from './question-card'
import { DiffViewer } from './diff-viewer'
import { parseUnifiedDiff } from '../../../shared/diff'
import { computeActiveTurnElapsedMs } from '../../../shared/timing'
import { filterVisibleProviders } from '../lib/model-catalog'
import type {
  ActiveTurnTiming,
  AttachmentInput,
  Autonomy,
  Project,
  ProviderInfo,
  Run,
  RunDetails,
  RunEvent,
  Settings,
  Task,
} from '../../../shared/types'

export function StartRunDialog({
  project,
  task,
  providers,
  settings,
  onStarted,
  close,
}: {
  project: Project
  task?: Task
  providers: ProviderInfo[]
  settings?: Settings
  onStarted: (run: Run) => void
  close: () => void
}) {
  const formId = useId()
  const visibleProviders = useMemo(
    () => filterVisibleProviders(providers, settings?.providers?.hiddenProviders),
    [providers, settings?.providers?.hiddenProviders],
  )
  const [selection, setSelection] = useState<ModelSelection | null>(() =>
    defaultModelSelection(providers, settings?.providers),
  )
  const [autonomy, setAutonomy] = useState<Autonomy>(
    () => settings?.agents?.defaultAutonomy ?? 'approve',
  )
  const [prompt, setPrompt] = useState(task ? `Implemente a tarefa: ${task.title}` : '')
  const [git, setGit] = useState<{ ready: boolean; dirty: boolean; message: string }>()
  const [busy, setBusy] = useState(false)
  const effectiveSelection = isValidModelSelection(selection, visibleProviders)
    ? selection
    : defaultModelSelection(providers, settings?.providers)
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
              providers={visibleProviders}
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
                <CodeBlockHeader>
                  <CodeBlockTitle className="font-mono text-xs text-muted-foreground">
                    {summarizeTrace(event.text)}
                  </CodeBlockTitle>
                  <CodeBlockActions>
                    <CodeBlockCopyButton value={event.text} aria-label="Copiar saída" />
                  </CodeBlockActions>
                </CodeBlockHeader>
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

function useLiveElapsedMs(
  activeTurn: ActiveTurnTiming | undefined,
  isActive: boolean,
  isPaused: boolean,
): number | null {
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!isActive || isPaused || !activeTurn) return
    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [activeTurn, isActive, isPaused])

  if (!activeTurn) return null
  return computeActiveTurnElapsedMs(activeTurn, nowMs)
}

function TimeLabel({ iso, prefix }: { iso: string; prefix: string }) {
  const { label, full } = formatMessageTime(iso)
  if (!label) return null
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={iso} className="tabular-nums">
          {label}
        </time>
      </TooltipTrigger>
      <TooltipContent>{`${prefix} ${full}`}</TooltipContent>
    </Tooltip>
  )
}

function DurationLabel({ timing }: { timing: ResolvedTurnTiming }) {
  const duration = formatDuration(timing.durationMs)
  const tooltip = timing.estimated
    ? `Tempo estimado de resposta: ${duration}`
    : `Tempo ativo de resposta: ${duration}`
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Clock className="size-3" aria-hidden />
          {duration}
        </span>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}

function StandaloneTurnTimingFooter({ timing }: { timing: ResolvedTurnTiming }) {
  const statusLabel = turnStatusLabel(timing.status)
  return (
    <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
      <span>{statusLabel}</span>
      <span aria-hidden>·</span>
      <TimeLabel iso={timing.completedAt} prefix={`${statusLabel} em`} />
      <span aria-hidden>·</span>
      <DurationLabel timing={timing} />
    </div>
  )
}

function TurnTimerBadge({
  run,
  lastCompletedTurn,
}: {
  run: Run
  lastCompletedTurn?: ResolvedTurnTiming
}) {
  const isActive = activeRun(run)
  const isPaused = run.status === 'waiting' || Boolean(run.activeTurn?.pausedAt)
  const elapsedMs = useLiveElapsedMs(run.activeTurn, isActive, isPaused)

  if (isActive && elapsedMs !== null) {
    const label = formatDuration(elapsedMs, { live: true })
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" className="gap-1 font-mono tabular-nums text-muted-foreground">
            {isPaused ? <Pause data-icon="inline-start" /> : <Clock data-icon="inline-start" />}
            {label}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          {isPaused
            ? `Cronômetro pausado aguardando você (${label})`
            : `Tempo ativo de resposta da IA (${label})`}
        </TooltipContent>
      </Tooltip>
    )
  }

  if (!isActive && lastCompletedTurn) {
    const duration = formatDuration(lastCompletedTurn.durationMs)
    const finished = formatMessageTime(lastCompletedTurn.completedAt).full
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" className="gap-1 font-mono tabular-nums text-muted-foreground">
            <Clock data-icon="inline-start" />
            {duration}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          {lastCompletedTurn.estimated
            ? `Última resposta (estimado): ${duration}${finished ? ` · ${finished}` : ''}`
            : `Última resposta: ${duration}${finished ? ` · ${finished}` : ''}`}
        </TooltipContent>
      </Tooltip>
    )
  }

  return null
}

function LiveTurnIndicator({ run }: { run: Run }) {
  const isActive = activeRun(run)
  const isPaused = run.status === 'waiting' || Boolean(run.activeTurn?.pausedAt)
  const elapsedMs = useLiveElapsedMs(run.activeTurn, isActive, isPaused)

  if (!isActive) return null

  const formatted = elapsedMs !== null ? formatDuration(elapsedMs, { live: true }) : null

  return (
    <MessageScrollerItem messageId="live-turn-indicator">
      <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
        {isPaused ? (
          <Pause className="size-3.5 shrink-0" aria-hidden />
        ) : (
          <Spinner className="size-3.5 shrink-0" />
        )}
        <span>
          {isPaused
            ? 'Aguardando você (pausado)'
            : run.status === 'starting'
              ? 'Iniciando resposta…'
              : 'Respondendo…'}
        </span>
        {formatted ? (
          <>
            <span aria-hidden>·</span>
            <span className="font-mono tabular-nums">{formatted}</span>
          </>
        ) : null}
      </div>
    </MessageScrollerItem>
  )
}

export function AgentChat({
  runId,
  providers,
  settings,
  onCode,
  draft,
  onDraftChange,
}: {
  runId: string
  providers: ProviderInfo[]
  settings?: Settings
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
  const [quotedText, setQuotedText] = useState<string | null>(null)
  const [focusTrigger, setFocusTrigger] = useState(0)
  const chatAreaRef = useRef<HTMLDivElement | null>(null)
  const text = draft ?? localText
  const setText = onDraftChange ?? setLocalText

  const handleQuoteSelection = useCallback((selected: string) => {
    setQuotedText(selected)
    setFocusTrigger((n) => n + 1)
  }, [])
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
  async function send(attachments: AttachmentInput[] = []) {
    if (!text.trim() && attachments.length === 0) return
    const payloadText = quotedText ? formatQuotedPrompt(quotedText, text) : text
    const currentRun = details?.run
    const enqueueNow = Boolean(
      currentRun &&
        (activeRun(currentRun) ||
          (currentRun.queuePaused && (currentRun.queuedPrompts?.length ?? 0) > 0)),
    )
    setSending(true)
    try {
      if (enqueueNow) {
        await window.tera.call('enqueuePrompt', {
          runId,
          text: payloadText,
          ...(attachments.length ? { attachments } : {}),
        })
      } else {
        await window.tera.call('sendMessage', {
          runId,
          text: payloadText,
          ...(attachments.length ? { attachments } : {}),
        })
        setSendTrigger((n) => n + 1)
      }
      setText('')
      setQuotedText(null)
    } catch (error) {
      reportError(error)
      throw error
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
  const turnTimings = useMemo<TurnTimingResolution>(
    () =>
      run && events
        ? resolveTurnTimings(events, run)
        : { byEventId: new Map(), standaloneAfterEventId: new Map() },
    [events, run],
  )
  const parsedProjectDiff = useMemo(() => parseUnifiedDiff(diff), [diff])
  if (!details || !run)
    return <Blank title="Carregando execução" description="Recuperando histórico local…" />
  const { approvals, questions } = details
  const pendingCount = approvals.length + questions.length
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
              {pendingCount > 0 && tab !== 'chat' && (
                <Badge variant="destructive" className="h-4 px-1 text-[10px]">
                  {pendingCount}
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
            <TurnTimerBadge run={run} lastCompletedTurn={turnTimings.lastCompletedTurn} />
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
          <div ref={chatAreaRef} className="relative min-h-0 flex-1 overflow-hidden">
            <SelectionQuoteToolbar containerRef={chatAreaRef} onAsk={handleQuoteSelection} />
            <MessageScrollerProvider autoScroll defaultScrollPosition="end">
              <ScrollToEndOnTrigger trigger={sendTrigger} />
              <MessageScroller>
                <MessageScrollerViewport>
                  <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-5">
                    {blocks.map((block) => {
                      if (block.type === 'trace-group') {
                        const lastTraceEvent = block.events[block.events.length - 1]
                        const standaloneTurn = lastTraceEvent
                          ? turnTimings.standaloneAfterEventId.get(lastTraceEvent.id)
                          : undefined
                        return (
                          <MessageScrollerItem key={block.id} messageId={block.id}>
                            <ActivityTraceGroup events={block.events} isLive={block.isLive} />
                            {standaloneTurn ? (
                              <StandaloneTurnTimingFooter timing={standaloneTurn} />
                            ) : null}
                          </MessageScrollerItem>
                        )
                      }

                      const event = block.event
                      const isUser = event.kind === 'user'
                      const isAssistant = event.kind === 'assistant'
                      const turnTiming = turnTimings.byEventId.get(event.id)
                      const standaloneTurn = turnTimings.standaloneAfterEventId.get(event.id)
                      const hasCopyableText = Boolean(event.text.trim())

                      return (
                        <MessageScrollerItem key={event.id} messageId={event.id}>
                          <Message align={isUser ? 'end' : 'start'}>
                            <MessageContent>
                              <MessageHeader>
                                {isUser ? (
                                  'Você'
                                ) : isAssistant ? (
                                  <ProviderLogo provider={run.provider} side="right" focusable />
                                ) : (
                                  'Tera'
                                )}
                              </MessageHeader>
                              {event.attachments && event.attachments.length > 0 && (
                                <MessageAttachments
                                  runId={runId}
                                  attachments={event.attachments}
                                  align={isUser ? 'end' : 'start'}
                                />
                              )}
                              {(event.text || !event.attachments?.length) && (
                                <Bubble
                                  variant={
                                    event.kind === 'error'
                                      ? 'destructive'
                                      : isUser
                                        ? 'secondary'
                                        : 'ghost'
                                  }
                                  className={isAssistant ? 'w-full max-w-full' : undefined}
                                >
                                  {isAssistant ? (
                                    <BubbleContent
                                      className="w-full"
                                      data-quote-source="assistant"
                                    >
                                      <Markdown content={event.text} />
                                    </BubbleContent>
                                  ) : (
                                    (() => {
                                      const parsedQuote = isUser
                                        ? parseQuotedMessage(event.text)
                                        : null
                                      if (!parsedQuote) {
                                        return (
                                          <BubbleContent className="whitespace-pre-wrap break-words">
                                            {event.text}
                                          </BubbleContent>
                                        )
                                      }
                                      return (
                                        <BubbleContent className="flex flex-col gap-2 whitespace-pre-wrap break-words">
                                          <div className="flex items-start gap-1.5 border-l-2 border-muted-foreground/40 pl-2 text-xs text-muted-foreground">
                                            <CornerDownRight
                                              className="mt-0.5 size-3 shrink-0"
                                              aria-hidden
                                            />
                                            <span className="line-clamp-3">
                                              {parsedQuote.quote}
                                            </span>
                                          </div>
                                          <div>{parsedQuote.body}</div>
                                        </BubbleContent>
                                      )
                                    })()
                                  )}
                                </Bubble>
                              )}
                              {isUser ? (
                                <MessageFooter className="gap-1.5">
                                  {hasCopyableText ? (
                                    <CopyButton
                                      value={event.text}
                                      label="Copiar prompt"
                                      className="opacity-0 transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100"
                                    />
                                  ) : null}
                                  <TimeLabel iso={event.createdAt} prefix="Enviado em" />
                                </MessageFooter>
                              ) : isAssistant ? (
                                <MessageFooter className="gap-2">
                                  <TimeLabel
                                    iso={turnTiming ? turnTiming.completedAt : event.createdAt}
                                    prefix={
                                      turnTiming
                                        ? `${turnStatusLabel(turnTiming.status)} em`
                                        : 'Respondido em'
                                    }
                                  />
                                  {turnTiming ? (
                                    <>
                                      <span aria-hidden>·</span>
                                      <DurationLabel timing={turnTiming} />
                                    </>
                                  ) : null}
                                  {hasCopyableText ? (
                                    <CopyButton
                                      getValue={() => markdownToPlainText(event.text)}
                                      label="Copiar resposta"
                                      className="opacity-0 transition-opacity group-hover/message:opacity-100 group-focus-within/message:opacity-100"
                                    />
                                  ) : null}
                                </MessageFooter>
                              ) : turnTiming ? (
                                <MessageFooter className="gap-2">
                                  <TimeLabel
                                    iso={turnTiming.completedAt}
                                    prefix={`${turnStatusLabel(turnTiming.status)} em`}
                                  />
                                  <span aria-hidden>·</span>
                                  <DurationLabel timing={turnTiming} />
                                </MessageFooter>
                              ) : null}
                            </MessageContent>
                          </Message>
                          {standaloneTurn ? (
                            <StandaloneTurnTimingFooter timing={standaloneTurn} />
                          ) : null}
                        </MessageScrollerItem>
                      )
                    })}
                    <LiveTurnIndicator run={run} />
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          </div>
          {(approvals.length > 0 || questions.length > 0) && (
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
              {questions.map((question) => (
                <QuestionCard
                  key={question.id}
                  question={question}
                  onSubmit={async (answers) => {
                    try {
                      await window.tera.call('answerQuestion', {
                        runId,
                        questionId: question.id,
                        action: 'submit',
                        answers,
                      })
                    } catch (error) {
                      reportError(error)
                    }
                  }}
                  onCancel={async () => {
                    try {
                      await window.tera.call('answerQuestion', {
                        runId,
                        questionId: question.id,
                        action: 'cancel',
                      })
                    } catch (error) {
                      reportError(error)
                    }
                  }}
                />
              ))}
            </div>
          )}
          <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4 pt-1">
            {run.queuedPrompts && run.queuedPrompts.length > 0 && (
              <PromptQueue
                items={run.queuedPrompts}
                paused={Boolean(run.queuePaused)}
                running={activeRun(run)}
                onUpdate={async (promptId, nextText, removeAttachmentIds) => {
                  try {
                    await window.tera.call('updateQueuedPrompt', {
                      runId,
                      promptId,
                      text: nextText,
                      ...(removeAttachmentIds?.length ? { removeAttachmentIds } : {}),
                    })
                  } catch (error) {
                    reportError(error)
                    throw error
                  }
                }}
                onRemove={async (promptId) => {
                  try {
                    await window.tera.call('removeQueuedPrompt', { runId, promptId })
                  } catch (error) {
                    reportError(error)
                  }
                }}
                onReorder={async (promptId, direction) => {
                  try {
                    await window.tera.call('reorderQueuedPrompt', { runId, promptId, direction })
                  } catch (error) {
                    reportError(error)
                  }
                }}
                onClear={async () => {
                  try {
                    await window.tera.call('clearQueue', { runId })
                  } catch (error) {
                    reportError(error)
                  }
                }}
                onTogglePaused={async (paused) => {
                  try {
                    await window.tera.call('setQueuePaused', { runId, paused })
                  } catch (error) {
                    reportError(error)
                  }
                }}
              />
            )}
            <PromptComposer
              value={text}
              onChange={setText}
              onSubmit={send}
              onStop={() => void window.tera.call('cancelRun', { runId }).catch(reportError)}
              placeholder={
                activeRun(run)
                  ? 'Enfileire o próximo prompt…'
                  : run.queuePaused && (run.queuedPrompts?.length ?? 0) > 0
                    ? 'Adicionar prompt à fila pausada…'
                    : 'Continue a conversa…'
              }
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
              allowQueue
              queueMode={
                activeRun(run) ||
                (Boolean(run.queuePaused) && (run.queuedPrompts?.length ?? 0) > 0)
              }
              autoSubmitSpeech={settings?.speech?.autoSubmit}
              submitting={sending}
              submitLabel={
                activeRun(run) ||
                (Boolean(run.queuePaused) && (run.queuedPrompts?.length ?? 0) > 0)
                  ? 'Adicionar à fila'
                  : run.status === 'interrupted' || run.status === 'cancelled'
                    ? 'Retomar'
                    : 'Enviar'
              }
              quotedText={quotedText}
              onClearQuote={() => setQuotedText(null)}
              focusTrigger={focusTrigger}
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
              <span className="flex flex-wrap items-center gap-1.5">
                <RunBadge run={run} />
                {(run.queuedPrompts?.length ?? 0) > 0 && (
                  <Badge variant="outline" className="gap-1 text-[10px] tabular-nums">
                    <ListOrdered data-icon="inline-start" />
                    {run.queuedPrompts!.length} na fila
                  </Badge>
                )}
              </span>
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
