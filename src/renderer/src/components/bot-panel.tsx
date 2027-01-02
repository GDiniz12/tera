import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Brain,
  CalendarClock,
  Copy,
  History,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Save,
  Settings2,
  Square,
  Trash2,
} from 'lucide-react'
import { describeCron, isValidCron, nextCronDates } from '../../../shared/cron'
import { permissionLevelMeta } from '../../../shared/permissions'
import type {
  AttachmentInput,
  Bot,
  BotRoutineLog,
  Project,
  ProviderInfo,
  Run,
  Settings,
} from '../../../shared/types'
import { filterVisibleProviders } from '@/lib/model-catalog'
import { providerLabel } from '@/lib/providers'
import { AgentChat } from './agent'
import {
  BloubAvatar,
  botStatusToBloubState,
  type BotVisualStatus,
} from './bloub-avatar'
import { activeRun, ProviderLogo, reportError, RunBadge } from './common'
import { PromptComposer } from './prompt-composer'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'

export function deriveBotVisualStatus(bot: Bot, botRuns: Run[]): BotVisualStatus {
  if (botRuns.some((r) => r.status === 'waiting')) return 'waiting'
  if (botRuns.some((r) => r.status === 'running' || r.status === 'starting')) return 'running'
  if (!bot.enabled) return 'paused'
  const latest = botRuns[0]
  if (latest?.status === 'failed') return 'failed'
  if (latest?.status === 'completed') {
    const ageMs = Date.now() - Date.parse(latest.createdAt)
    if (Number.isFinite(ageMs) && ageMs < 60_000) return 'completed'
  }
  return 'idle'
}

const STATUS_BADGE_LABELS: Record<BotVisualStatus, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  idle: { label: 'Pronto', variant: 'secondary' },
  running: { label: 'Executando', variant: 'default' },
  waiting: { label: 'Aguardando aprovação', variant: 'destructive' },
  completed: { label: 'Concluído', variant: 'secondary' },
  failed: { label: 'Última execução falhou', variant: 'destructive' },
  paused: { label: 'Pausado', variant: 'outline' },
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function BotPanel({
  bot,
  project,
  runs,
  providers,
  settings,
  onBack,
  onEdit,
  onClone,
  onDeleted,
  onCode,
}: {
  bot: Bot
  project: Project
  runs: Run[]
  providers: ProviderInfo[]
  settings?: Settings
  onBack: () => void
  onEdit: (bot: Bot) => void
  onClone: (bot: Bot) => void
  onDeleted: () => void
  onCode: () => void
}) {
  const botRuns = useMemo(() => runs.filter((r) => r.botId === bot.id), [runs, bot.id])
  const visualStatus = useMemo(() => deriveBotVisualStatus(bot, botRuns), [bot, botRuns])
  const bloubState = botStatusToBloubState(visualStatus)
  const activeBotRun = useMemo(() => botRuns.find(activeRun), [botRuns])

  const [tab, setTab] = useState<'chat' | 'routines' | 'memory' | 'config'>('chat')
  const [selectedRunId, setSelectedRunId] = useState<string | undefined>(botRuns[0]?.id)
  const [composeNew, setComposeNew] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [sending, setSending] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [memoryDraft, setMemoryDraft] = useState(bot.memory)
  const [savingMemory, setSavingMemory] = useState(false)
  const [logs, setLogs] = useState<BotRoutineLog[]>([])
  const [triggeringId, setTriggeringId] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    setMemoryDraft(bot.memory)
  }, [bot.id, bot.memory])

  useEffect(() => {
    if (!composeNew && (!selectedRunId || !botRuns.some((r) => r.id === selectedRunId))) {
      setSelectedRunId(botRuns[0]?.id)
    }
  }, [botRuns, selectedRunId, composeNew])

  const loadLogs = useCallback(() => {
    void window.tera
      .call('botLogs', { botId: bot.id })
      .then(setLogs)
      .catch(reportError)
  }, [bot.id])

  useEffect(() => {
    if (tab === 'routines') loadLogs()
  }, [tab, loadLogs, bot.updatedAt])

  const currentRun = useMemo(
    () => (composeNew ? undefined : botRuns.find((r) => r.id === selectedRunId)),
    [botRuns, selectedRunId, composeNew],
  )
  const visibleProviders = useMemo(
    () => filterVisibleProviders(providers, settings?.providers?.hiddenProviders),
    [providers, settings?.providers?.hiddenProviders],
  )

  async function handleToggleBot(nextEnabled: boolean) {
    try {
      await window.tera.call('setBotEnabled', { botId: bot.id, enabled: nextEnabled })
    } catch (error) {
      reportError(error)
    }
  }

  async function handleToggleRoutine(routineId: string, nextEnabled: boolean) {
    try {
      await window.tera.call('setBotRoutineEnabled', {
        botId: bot.id,
        routineId,
        enabled: nextEnabled,
      })
    } catch (error) {
      reportError(error)
    }
  }

  async function handleTriggerRoutine(routineId: string) {
    setTriggeringId(routineId)
    try {
      const run = await window.tera.call('triggerBotRoutine', { botId: bot.id, routineId })
      if (run) {
        setComposeNew(false)
        setSelectedRunId(run.id)
        setTab('chat')
      }
      loadLogs()
    } catch (error) {
      reportError(error)
    } finally {
      setTriggeringId(null)
    }
  }

  async function handleSendManual(attachments: AttachmentInput[]) {
    if (!prompt.trim() && attachments.length === 0) return
    setSending(true)
    try {
      const run = await window.tera.call('sendBotMessage', {
        botId: bot.id,
        text: prompt.trim(),
        attachments: attachments.length > 0 ? attachments : undefined,
        newRun: composeNew || bot.historyMode === 'isolated',
      })
      setPrompt('')
      setComposeNew(false)
      setSelectedRunId(run.id)
    } catch (error) {
      reportError(error)
    } finally {
      setSending(false)
    }
  }

  async function handleSaveMemory() {
    setSavingMemory(true)
    try {
      await window.tera.call('updateBotMemory', { botId: bot.id, memory: memoryDraft })
      toast.success('Memória do bot salva')
    } catch (error) {
      reportError(error)
    } finally {
      setSavingMemory(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await window.tera.call('deleteBot', { botId: bot.id })
      toast.success(`Bot "${bot.name}" excluído`)
      setDeleteOpen(false)
      onDeleted()
    } catch (error) {
      reportError(error)
    } finally {
      setDeleting(false)
    }
  }

  const statusMeta = STATUS_BADGE_LABELS[visualStatus]
  const memoryDirty = memoryDraft !== bot.memory

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Voltar para conversas"
            onClick={onBack}
          >
            <ArrowLeft />
          </Button>
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-background">
            <BloubAvatar
              size={34}
              shape={bot.avatar.shape}
              color={bot.avatar.color}
              expression={bot.avatar.expression}
              state={bloubState}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold">{bot.name}</h2>
              <Badge variant={statusMeta.variant} className="text-[10px]">
                {statusMeta.label}
              </Badge>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {bot.role || bot.description || project.name}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {activeBotRun ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                void window.tera.call('cancelRun', { runId: activeBotRun.id }).catch(reportError)
              }
            >
              <Square data-icon="inline-start" />
              Parar
            </Button>
          ) : bot.routines.length > 0 ? (
            <Button
              size="xs"
              variant="outline"
              disabled={triggeringId !== null}
              onClick={() => void handleTriggerRoutine(bot.routines[0]!.id)}
            >
              {triggeringId !== null ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Play data-icon="inline-start" />
              )}
              Executar agora
            </Button>
          ) : null}

          <div className="flex items-center gap-1.5 rounded-md border px-2 py-1">
            <span className="text-[11px] text-muted-foreground">
              {bot.enabled ? 'Ativo' : 'Pausado'}
            </span>
            <Switch checked={bot.enabled} onCheckedChange={(v) => void handleToggleBot(v)} />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Ações do bot">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => onEdit(bot)}>
                  <Pencil />
                  Editar bot
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onClone(bot)}>
                  <Copy />
                  Clonar para projeto…
                </DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 />
                  Excluir bot
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as typeof tab)}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-1.5">
          <TabsList className="h-7">
            <TabsTrigger value="chat" className="gap-1.5 text-xs">
              Chat & Execuções
              {botRuns.length > 0 ? (
                <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                  {botRuns.length}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="routines" className="gap-1.5 text-xs">
              <CalendarClock />
              Rotinas
              <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                {bot.routines.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="memory" className="gap-1.5 text-xs">
              <Brain />
              Memória{memoryDirty ? ' •' : ''}
            </TabsTrigger>
            <TabsTrigger value="config" className="gap-1.5 text-xs">
              <Settings2 />
              Configuração
            </TabsTrigger>
          </TabsList>

          {tab === 'chat' ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setComposeNew(true)
              }}
            >
              <Plus data-icon="inline-start" />
              Nova conversa
            </Button>
          ) : null}
        </div>

        <TabsContent value="chat" className="m-0 flex min-h-0 flex-1 flex-col">
          {botRuns.length > 0 ? (
            <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b px-4 py-1.5">
              {botRuns.slice(0, 12).map((run) => (
                <Button
                  key={run.id}
                  size="xs"
                  variant={!composeNew && run.id === selectedRunId ? 'secondary' : 'ghost'}
                  className="max-w-56 shrink-0 gap-1.5"
                  onClick={() => {
                    setComposeNew(false)
                    setSelectedRunId(run.id)
                  }}
                >
                  <span className="truncate">{run.title.replace(`${bot.name} — `, '')}</span>
                  {run.trigger === 'cron' ? (
                    <Badge variant="outline" className="h-4 px-1 text-[9px]">
                      Cron
                    </Badge>
                  ) : null}
                  <RunBadge run={run} />
                </Button>
              ))}
            </div>
          ) : null}

          <div className="flex min-h-0 flex-1 flex-col">
            {currentRun ? (
              <AgentChat
                key={currentRun.id}
                runId={currentRun.id}
                providers={providers}
                settings={settings}
                draft={drafts[currentRun.id] ?? ''}
                onDraftChange={(value) =>
                  setDrafts((prev) => ({ ...prev, [currentRun.id]: value }))
                }
                onCode={onCode}
              />
            ) : (
              <div className="flex h-full min-h-0 flex-col justify-between">
                <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                  <BloubAvatar
                    size={84}
                    shape={bot.avatar.shape}
                    color={bot.avatar.color}
                    expression={bot.avatar.expression}
                    state={bloubState}
                  />
                  <div className="flex flex-col gap-1">
                    <h3 className="text-base font-semibold">Converse com {bot.name}</h3>
                    <p className="max-w-md text-xs text-muted-foreground">
                      {bot.description ||
                        'Envie uma mensagem direta ou dispare uma rotina agendada.'}
                    </p>
                  </div>
                </div>
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-4 pt-1">
                  <PromptComposer
                    value={prompt}
                    onChange={setPrompt}
                    onSubmit={handleSendManual}
                    placeholder={`Enviar instrução para ${bot.name}...`}
                    ariaLabel={`Mensagem para ${bot.name}`}
                    providers={visibleProviders}
                    modelValue={{
                      provider: bot.provider,
                      model: bot.model,
                      effort: bot.effort,
                    }}
                    onModelChange={() => {}}
                    autonomy={bot.autonomy}
                    onAutonomyChange={() => {}}
                    autoSubmitSpeech={settings?.speech?.autoSubmit}
                    submitting={sending}
                    submitDisabled={Boolean(activeBotRun)}
                  />
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="routines" className="m-0 min-h-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="flex flex-col gap-4 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-medium">Rotinas proativas</h3>
                  <p className="text-xs text-muted-foreground">
                    Cada rotina roda no horário configurado enquanto o Tera estiver aberto.
                  </p>
                </div>
                <Button size="xs" variant="outline" onClick={() => onEdit(bot)}>
                  <Pencil data-icon="inline-start" />
                  Gerenciar rotinas
                </Button>
              </div>

              {bot.routines.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
                    <p className="text-sm font-medium">Nenhuma rotina agendada</p>
                    <p className="text-xs text-muted-foreground">
                      Adicione uma rotina cron para que {bot.name} trabalhe proativamente neste
                      projeto.
                    </p>
                    <Button size="sm" variant="outline" onClick={() => onEdit(bot)}>
                      <Plus data-icon="inline-start" />
                      Configurar rotinas
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="flex flex-col gap-3">
                  {bot.routines.map((routine) => {
                    const nextFire = isValidCron(routine.cron)
                      ? nextCronDates(routine.cron, 1)[0]
                      : undefined
                    return (
                      <Card key={routine.id}>
                        <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
                          <div className="min-w-0">
                            <CardTitle className="flex items-center gap-2 text-sm">
                              <span className="truncate">{routine.name}</span>
                              {routine.lastStatus === 'failed' ? (
                                <Badge variant="destructive" className="text-[10px]">
                                  Falhou
                                </Badge>
                              ) : routine.lastStatus === 'skipped' ? (
                                <Badge variant="outline" className="text-[10px]">
                                  Ignorado (ocupado)
                                </Badge>
                              ) : routine.lastStatus === 'running' ? (
                                <Badge variant="default" className="text-[10px]">
                                  Em execução
                                </Badge>
                              ) : routine.lastStatus === 'completed' ? (
                                <Badge variant="secondary" className="text-[10px]">
                                  Concluído
                                </Badge>
                              ) : null}
                            </CardTitle>
                            <CardDescription className="mt-0.5 text-xs">
                              {describeCron(routine.cron)} ·{' '}
                              <span className="font-mono">{routine.cron}</span>
                            </CardDescription>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={Boolean(activeBotRun) || triggeringId !== null}
                              onClick={() => void handleTriggerRoutine(routine.id)}
                            >
                              {triggeringId === routine.id ? (
                                <Spinner data-icon="inline-start" />
                              ) : (
                                <Play data-icon="inline-start" />
                              )}
                              Executar
                            </Button>
                            <Switch
                              checked={routine.enabled}
                              onCheckedChange={(v) => void handleToggleRoutine(routine.id, v)}
                            />
                          </div>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-2 text-xs">
                          <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-2.5 text-muted-foreground">
                            {routine.prompt}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>
                              Último disparo: {formatDateTime(routine.lastTriggeredAt)}
                            </span>
                            {bot.enabled && routine.enabled && nextFire ? (
                              <span>
                                Próximo: {formatDateTime(nextFire.toISOString())}
                              </span>
                            ) : (
                              <span>Agendamento pausado</span>
                            )}
                          </div>
                          {routine.lastError ? (
                            <p className="text-[11px] text-destructive">{routine.lastError}</p>
                          ) : null}
                        </CardContent>
                      </Card>
                    )
                  })}
                </div>
              )}

              <Separator />

              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <History className="size-3.5" />
                  Histórico recente de disparos
                </div>
                {logs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Nenhum disparo registrado ainda.
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {logs.slice(0, 25).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium">
                              {entry.routineName || 'Rotina'}
                            </span>
                            <Badge variant="outline" className="text-[10px]">
                              {entry.trigger === 'cron' ? 'Cron' : 'Manual'}
                            </Badge>
                            <Badge
                              variant={
                                entry.status === 'failed'
                                  ? 'destructive'
                                  : entry.status === 'completed'
                                    ? 'secondary'
                                    : 'outline'
                              }
                              className="text-[10px]"
                            >
                              {entry.status === 'started'
                                ? 'Iniciado'
                                : entry.status === 'completed'
                                  ? 'Concluído'
                                  : entry.status === 'failed'
                                    ? 'Falhou'
                                    : 'Ignorado'}
                            </Badge>
                          </div>
                          {entry.message ? (
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                              {entry.message}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-[11px] text-muted-foreground">
                            {formatDateTime(entry.createdAt)}
                          </span>
                          {entry.runId && botRuns.some((r) => r.id === entry.runId) ? (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => {
                                setComposeNew(false)
                                setSelectedRunId(entry.runId)
                                setTab('chat')
                              }}
                            >
                              Abrir
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent value="memory" className="m-0 flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium">Memória persistente</h3>
              <p className="text-xs text-muted-foreground">
                Salva no SQLite local do Tera (sem alterar arquivos do projeto). Injetada no
                contexto do bot e atualizável automaticamente por ele ao final das respostas.
              </p>
            </div>
            <Button
              size="sm"
              disabled={!memoryDirty || savingMemory}
              onClick={() => void handleSaveMemory()}
            >
              {savingMemory ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Save data-icon="inline-start" />
              )}
              Salvar memória
            </Button>
          </div>
          <Textarea
            value={memoryDraft}
            onChange={(e) => setMemoryDraft(e.target.value)}
            placeholder="Notas, aprendizados, contexto recorrente e decisões que este bot deve lembrar entre execuções..."
            className="min-h-0 flex-1 font-mono text-xs"
          />
        </TabsContent>

        <TabsContent value="config" className="m-0 min-h-0 flex-1 overflow-hidden">
          <ScrollArea className="h-full">
            <div className="flex flex-col gap-4 p-4">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="text-sm">Resumo da configuração</CardTitle>
                    <CardDescription className="text-xs">
                      Parâmetros de execução deste bot em {project.name}.
                    </CardDescription>
                  </div>
                  <Button size="xs" variant="outline" onClick={() => onEdit(bot)}>
                    <Pencil data-icon="inline-start" />
                    Editar
                  </Button>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-xs">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <p className="text-muted-foreground">Provedor</p>
                      <div className="mt-1 flex items-center gap-1.5 font-medium">
                        <ProviderLogo provider={bot.provider} />
                        {providerLabel(bot.provider)}
                      </div>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Modelo</p>
                      <p className="mt-1 truncate font-medium">
                        {bot.model || 'Padrão'}
                        {bot.effort ? ` (${bot.effort})` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Autonomia</p>
                      <p className="mt-1 font-medium">
                        {permissionLevelMeta(bot.autonomy).label}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Histórico</p>
                      <p className="mt-1 font-medium">
                        {bot.historyMode === 'continuous'
                          ? 'Conversa contínua'
                          : 'Execução isolada'}
                      </p>
                    </div>
                  </div>
                  <Separator />
                  <div>
                    <p className="mb-1 text-muted-foreground">Instruções complementares</p>
                    <p className="whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs">
                      {bot.instructions.trim() || 'Nenhuma instrução adicional definida.'}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir bot &ldquo;{bot.name}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação é irreversível. O bot, todas as suas rotinas, memória persistente e todo o
              histórico de execuções gerado por ele serão excluídos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault()
                void handleDelete()
              }}
            >
              {deleting ? <Spinner data-icon="inline-start" /> : null}
              Excluir permanentemente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
