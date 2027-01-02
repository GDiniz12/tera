import { useOpenTab } from '@/lib/navigation'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bot as BotIcon,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Code2,
  ExternalLink,
  File,
  Folder,
  ListOrdered,
  PanelLeftIcon,
  PanelRightIcon,
  Pause,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Square,
  Terminal,
} from 'lucide-react'
import { cn } from 'cn'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Blank, ProviderLogo, RunBadge, activeRun, reportError } from './common'
import { AgentChat } from './agent'
import { BloubAvatar, botStatusToBloubState } from './bloub-avatar'
import { BotEditorDialog, CloneBotDialog } from './bot-editor-dialog'
import { BotPanel, deriveBotVisualStatus } from './bot-panel'
import { defaultModelSelection, isValidModelSelection, type ModelSelection } from './model-selector'
import { PromptComposer } from './prompt-composer'
import { filterVisibleProviders } from '../lib/model-catalog'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import type {
  AttachmentInput,
  Autonomy,
  Bot,
  FileEntry,
  Project,
  ProviderInfo,
  Run,
  Settings,
} from '../../../shared/types'

const CodeEditor = lazy(() => import('./code-editor'))
const TerminalPanel = lazy(() => import('./terminal-panel'))

function Files({
  projectId,
  path = '',
  choose,
  chooseInNewTab,
  version,
}: {
  projectId: string
  path?: string
  choose: (path: string) => void
  chooseInNewTab: (path: string) => void
  version: number
}) {
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  useEffect(() => {
    let active = true
    void window.tera
      .call('listFiles', { projectId, path })
      .then((files) => {
        if (active) setEntries(files)
      })
      .catch(reportError)
    return () => {
      active = false
    }
  }, [projectId, path, version])
  return (
    <div className="flex flex-col gap-0.5">
      {entries.map((entry) => (
        <div key={entry.path}>
          <div className="group/file flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="sm"
              className="min-w-0 flex-1 justify-start gap-2 px-2 font-normal"
              onClick={(event) =>
                entry.directory
                  ? setExpanded((s) => ({ ...s, [entry.path]: !s[entry.path] }))
                  : event.ctrlKey || event.metaKey
                    ? chooseInNewTab(entry.path)
                    : choose(entry.path)
              }
              onAuxClick={(event) => {
                if (!entry.directory && event.button === 1) {
                  event.preventDefault()
                  chooseInNewTab(entry.path)
                }
              }}
            >
              {entry.directory ? (
                expanded[entry.path] ? (
                  <ChevronDown />
                ) : (
                  <ChevronRight />
                )
              ) : (
                <span className="size-4 shrink-0" />
              )}
              {entry.directory ? <Folder /> : <File />}
              <span className="truncate">{entry.name}</span>
            </Button>
            {!entry.directory ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Abrir ${entry.name} em nova aba`}
                    className="shrink-0 opacity-0 transition-opacity group-hover/file:opacity-100 group-focus-within/file:opacity-100"
                    onClick={() => chooseInNewTab(entry.path)}
                  >
                    <ExternalLink />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Abrir em nova aba</TooltipContent>
              </Tooltip>
            ) : null}
          </div>
          {entry.directory && expanded[entry.path] && (
            <div className="pl-4">
              <Files
                projectId={projectId}
                path={entry.path}
                choose={choose}
                chooseInNewTab={chooseInNewTab}
                version={version}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

export function Workspace({
  project,
  projects = [],
  runs,
  bots = [],
  selectedRun,
  selectRun,
  onStarted,
  providers,
  settings,
  newConversation,
  onNewConversation,
  onDirty,
  active = true,
  terminalOpen = false,
  onTerminalOpenChange,
  terminalCount = 0,
  onTerminalSessionCountChange,
}: {
  project: Project
  projects?: Project[]
  runs: Run[]
  bots?: Bot[]
  selectedRun?: string
  onStarted: (id: string) => void
  selectRun: (id: string) => void
  providers: ProviderInfo[]
  settings?: Settings
  newConversation: number
  onNewConversation: () => void
  onDirty?: (dirty: boolean) => void
  active?: boolean
  terminalOpen?: boolean
  onTerminalOpenChange?: (open: boolean) => void
  terminalCount?: number
  onTerminalSessionCountChange?: (count: number) => void
}) {
  const openTab = useOpenTab()
  const [filesOpen, setFilesOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const [rightTab, setRightTab] = useState<'conversations' | 'agents' | 'code' | 'terminal'>(
    terminalOpen ? 'terminal' : 'conversations',
  )
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null)
  const [botEditorOpen, setBotEditorOpen] = useState(false)
  const [editingBot, setEditingBot] = useState<Bot | null>(null)
  const [cloningBot, setCloningBot] = useState<Bot | null>(null)
  const [codeMounted, setCodeMounted] = useState(false)
  const [codeDirty, setCodeDirty] = useState(false)
  const [selectedFile, setSelectedFile] = useState<{ path: string; seq: number } | null>(null)
  const [terminalMounted, setTerminalMounted] = useState(terminalOpen)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FileEntry[]>([])
  const [version, setVersion] = useState(0)
  const [prompt, setPrompt] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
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
  const [starting, setStarting] = useState(false)
  const effectiveSelection = isValidModelSelection(selection, visibleProviders)
    ? selection
    : defaultModelSelection(providers, settings?.providers)
  useEffect(() => {
    setPrompt('')
    setSelectedBotId(null)
    setAutonomy(settings?.agents?.defaultAutonomy ?? 'approve')
    setSelection(defaultModelSelection(providers, settings?.providers))
  }, [newConversation])
  useEffect(() => {
    if (!selectedRun) return
    const run = runs.find((item) => item.id === selectedRun)
    if (run?.botId) {
      setSelectedBotId(run.botId)
    }
  }, [selectedRun, runs])
  useEffect(() => {
    if (terminalOpen) {
      setRightOpen(true)
      setRightTab('terminal')
      setTerminalMounted(true)
    } else {
      setRightTab((current) => (current === 'terminal' ? 'conversations' : current))
    }
  }, [terminalOpen])
  function handleRightTabChange(value: string) {
    const next: 'conversations' | 'agents' | 'code' | 'terminal' =
      value === 'terminal'
        ? 'terminal'
        : value === 'code'
          ? 'code'
          : value === 'agents'
            ? 'agents'
            : 'conversations'
    setRightTab(next)
    if (next === 'code') {
      setCodeMounted(true)
      onTerminalOpenChange?.(false)
    } else if (next === 'terminal') {
      setTerminalMounted(true)
      onTerminalOpenChange?.(true)
    } else {
      onTerminalOpenChange?.(false)
    }
  }
  const handleCodeDirty = useCallback(
    (dirty: boolean) => {
      setCodeDirty(dirty)
      onDirty?.(dirty)
    },
    [onDirty],
  )
  useEffect(
    () =>
      window.tera.onChange((event) => {
        if (event.type === 'files') setVersion((v) => v + 1)
      }),
    [],
  )
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      if (!query.trim()) {
        setResults([])
        return
      }
      void window.tera
        .call('searchFiles', { projectId: project.id, query })
        .then((files) => {
          if (active) setResults(files)
        })
        .catch(reportError)
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [project.id, query, version])
  function open(path: string) {
    setSelectedFile((current) => ({ path, seq: (current?.seq ?? 0) + 1 }))
    setCodeMounted(true)
    setRightOpen(true)
    setRightTab('code')
    onTerminalOpenChange?.(false)
  }
  function openInNewTab(path?: string) {
    openTab({ view: 'file', projectId: project.id, ...(path ? { path } : {}) })
  }

  async function startConversation(attachments: AttachmentInput[] = []) {
    if ((!prompt.trim() && attachments.length === 0) || starting || !effectiveSelection) return
    setStarting(true)
    try {
      const run = await window.tera.call('startRun', {
        projectId: project.id,
        provider: effectiveSelection.provider,
        model: effectiveSelection.model,
        effort: effectiveSelection.effort,
        autonomy,
        prompt,
        ...(attachments.length ? { attachments } : {}),
      })
      setPrompt('')
      onStarted(run.id)
    } catch (error) {
      reportError(error)
      throw error
    } finally {
      setStarting(false)
    }
  }
  const conversationRuns = useMemo(() => runs.filter((run) => !run.botId), [runs])
  const projectBots = useMemo(
    () => bots.filter((bot) => bot.projectId === project.id),
    [bots, project.id],
  )
  const selectedBot = useMemo(
    () => projectBots.find((bot) => bot.id === selectedBotId) ?? null,
    [projectBots, selectedBotId],
  )
  const current = conversationRuns.find((run) => run.id === selectedRun)
  const activeRuns = conversationRuns.filter(activeRun)
  const activeBotRuns = runs.filter((run) => Boolean(run.botId) && activeRun(run))
  const hasWaitingBot = activeBotRuns.some((run) => run.status === 'waiting')
  const anyBotEnabled = projectBots.some((bot) => bot.enabled)
  const waitingOtherRun = activeRuns.find(
    (run) => run.id !== selectedRun && run.status === 'waiting',
  )
  const hasWaitingRun = activeRuns.some((run) => run.status === 'waiting')
  return (
    <ResizablePanelGroup orientation="horizontal" className="h-full">
      {filesOpen && (
        <>
          <ResizablePanel id="files" defaultSize="19%" minSize="160px" maxSize="32%">
            <div className="flex h-full min-h-0 flex-col border-r">
              <div className="flex items-center justify-between px-3 py-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Arquivos
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Atualizar arquivos"
                  onClick={() => setVersion((v) => v + 1)}
                >
                  <Search />
                </Button>
              </div>
              <div className="px-3 pb-3">
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar arquivo…"
                  aria-label="Buscar arquivo"
                />
              </div>
              <ScrollArea className="min-h-0 flex-1 px-2">
                {query ? (
                  results.map((entry) => (
                    <div key={entry.path} className="group/file flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-w-0 flex-1 justify-start"
                        onClick={(event) =>
                          event.ctrlKey || event.metaKey
                            ? openInNewTab(entry.path)
                            : open(entry.path)
                        }
                        onAuxClick={(event) => {
                          if (event.button === 1) {
                            event.preventDefault()
                            openInNewTab(entry.path)
                          }
                        }}
                      >
                        <File data-icon="inline-start" />
                        <span className="truncate">{entry.path}</span>
                      </Button>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Abrir ${entry.path} em nova aba`}
                            className="shrink-0 opacity-0 transition-opacity group-hover/file:opacity-100 group-focus-within/file:opacity-100"
                            onClick={() => openInNewTab(entry.path)}
                          >
                            <ExternalLink />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="right">Abrir em nova aba</TooltipContent>
                      </Tooltip>
                    </div>
                  ))
                ) : (
                  <Files
                    projectId={project.id}
                    choose={open}
                    chooseInNewTab={openInNewTab}
                    version={version}
                  />
                )}
              </ScrollArea>
            </div>
          </ResizablePanel>
          <ResizableHandle />
        </>
      )}
      <ResizablePanel id="chat" minSize="350px">
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
            <div className="flex min-w-0 items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={
                      filesOpen ? 'Recolher arquivos do projeto' : 'Expandir arquivos do projeto'
                    }
                    onClick={() => setFilesOpen((openState) => !openState)}
                  >
                    <PanelLeftIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  {filesOpen ? 'Recolher arquivos' : 'Expandir arquivos'}
                </TooltipContent>
              </Tooltip>
              <span className="truncate text-sm font-medium">
                {current?.title ?? 'Nova conversa'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {waitingOtherRun && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="xs"
                      variant="destructive"
                      onClick={() => selectRun(waitingOtherRun.id)}
                    >
                      <ShieldAlert data-icon="inline-start" />
                      Permissão pendente
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    Abrir “{waitingOtherRun.title}” para responder à permissão
                  </TooltipContent>
                </Tooltip>
              )}
              {activeRuns.length > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        setRightOpen(true)
                        setRightTab('conversations')
                        onTerminalOpenChange?.(false)
                      }}
                    >
                      <Spinner data-icon="inline-start" />
                      {activeRuns.length === 1 ? '1 ativa' : `${activeRuns.length} ativas`}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    Ver conversas em execução em paralelo
                  </TooltipContent>
                </Tooltip>
              )}
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={rightOpen ? 'Recolher painel direito' : 'Expandir painel direito'}
                onClick={() => {
                  const nextOpen = !rightOpen
                  setRightOpen(nextOpen)
                  if (!nextOpen && rightTab === 'terminal') {
                    onTerminalOpenChange?.(false)
                  }
                }}
              >
                <PanelRightIcon />
              </Button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            {selectedBot ? (
              <BotPanel
                key={selectedBot.id}
                bot={selectedBot}
                project={project}
                runs={runs}
                providers={providers}
                settings={settings}
                onBack={() => setSelectedBotId(null)}
                onEdit={(target) => {
                  setEditingBot(target)
                  setBotEditorOpen(true)
                }}
                onClone={(target) => setCloningBot(target)}
                onDeleted={() => setSelectedBotId(null)}
                onCode={() => {
                  setCodeMounted(true)
                  setRightOpen(true)
                  setRightTab('code')
                  onTerminalOpenChange?.(false)
                }}
              />
            ) : current ? (
              <AgentChat
                key={current.id}
                runId={current.id}
                providers={providers}
                settings={settings}
                draft={drafts[current.id] ?? ''}
                onDraftChange={(value) => setDrafts((prev) => ({ ...prev, [current.id]: value }))}
                onCode={() => {
                  setCodeMounted(true)
                  setRightOpen(true)
                  setRightTab('code')
                  onTerminalOpenChange?.(false)
                }}
              />
            ) : (
              <div className="flex h-full min-h-0 flex-col justify-between">
                <div className="flex flex-1 items-center justify-center px-6 text-center">
                  <div className="flex flex-col items-center gap-2">
                    {activeRuns.length > 0 && (
                      <Badge variant="secondary">
                        <Spinner data-icon="inline-start" />
                        {activeRuns.length === 1
                          ? '1 conversa em andamento em paralelo'
                          : `${activeRuns.length} conversas em andamento em paralelo`}
                      </Badge>
                    )}
                    <h2 className="text-xl font-semibold">Vamos criar algo em {project.name}</h2>
                    <p className="text-sm text-muted-foreground">
                      {activeRuns.length > 0
                        ? 'Você pode iniciar outra conversa enquanto a IA continua trabalhando nas demais.'
                        : 'Converse com a IA sobre este projeto. A conversa começa quando você enviar a primeira mensagem.'}
                    </p>
                  </div>
                </div>
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pb-4 pt-1">
                  <PromptComposer
                    value={prompt}
                    onChange={setPrompt}
                    onSubmit={startConversation}
                    placeholder="O que você quer fazer neste projeto?"
                    ariaLabel="Mensagem inicial"
                    providers={visibleProviders}
                    modelValue={effectiveSelection}
                    onModelChange={setSelection}
                    autonomy={autonomy}
                    onAutonomyChange={setAutonomy}
                    autoSubmitSpeech={settings?.speech?.autoSubmit}
                    submitting={starting}
                    submitDisabled={!effectiveSelection}
                  />
                  <p className="text-center text-xs text-muted-foreground">
                    {providers.some((item) => item.connected)
                      ? autonomy === 'autonomous'
                        ? 'Enter para enviar · Shift + Enter para nova linha · Cole imagens com Ctrl+V ou anexe arquivos · Acesso completo ativo.'
                        : 'Enter para enviar · Shift + Enter para nova linha · Cole imagens com Ctrl+V ou anexe arquivos.'
                      : 'Conecte um provedor em Configurações para começar.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </ResizablePanel>
      {rightOpen && (
        <>
          <ResizableHandle />
          <ResizablePanel id="right" defaultSize="38%" minSize="260px">
            <Tabs
              value={rightTab}
              onValueChange={handleRightTabChange}
              className="flex h-full min-h-0 flex-col gap-0"
            >
              <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
                <TabsList className="h-7">
                  <TabsTrigger value="conversations" className="gap-1.5 px-2 py-0.5 text-xs">
                    Conversas
                    {activeRuns.length > 0 && (
                      <Badge
                        variant={hasWaitingRun ? 'destructive' : 'secondary'}
                        className="h-4 px-1 text-[10px]"
                      >
                        {activeRuns.length}
                      </Badge>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="agents" className="gap-1.5 px-2 py-0.5 text-xs">
                    <BotIcon />
                    Agentes
                    {activeBotRuns.length > 0 ? (
                      <Badge
                        variant={hasWaitingBot ? 'destructive' : 'secondary'}
                        className="h-4 px-1 text-[10px]"
                      >
                        {activeBotRuns.length}
                      </Badge>
                    ) : projectBots.length > 0 ? (
                      <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                        {projectBots.length}
                      </Badge>
                    ) : null}
                  </TabsTrigger>
                  <TabsTrigger value="code" className="gap-1.5 px-2 py-0.5 text-xs">
                    <Code2 />
                    Código{codeDirty ? ' •' : ''}
                  </TabsTrigger>
                  <TabsTrigger value="terminal" className="gap-1.5 px-2 py-0.5 text-xs">
                    <Terminal />
                    Terminal
                    {terminalCount > 0 && (
                      <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                        {terminalCount}
                      </Badge>
                    )}
                  </TabsTrigger>
                </TabsList>
                {rightTab === 'conversations' ? (
                  <Button size="xs" variant="outline" onClick={onNewConversation}>
                    <Plus data-icon="inline-start" />
                    Nova
                  </Button>
                ) : rightTab === 'agents' ? (
                  <div className="flex items-center gap-1">
                    {projectBots.length > 0 ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={
                              anyBotEnabled ? 'Pausar todos os bots' : 'Ativar todos os bots'
                            }
                            onClick={() =>
                              void window.tera
                                .call('setAllBotsEnabled', {
                                  projectId: project.id,
                                  enabled: !anyBotEnabled,
                                })
                                .catch(reportError)
                            }
                          >
                            {anyBotEnabled ? <Pause /> : <Play />}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="left">
                          {anyBotEnabled ? 'Pausar todos os bots' : 'Ativar todos os bots'}
                        </TooltipContent>
                      </Tooltip>
                    ) : null}
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setEditingBot(null)
                        setBotEditorOpen(true)
                      }}
                    >
                      <Plus data-icon="inline-start" />
                      Novo
                    </Button>
                  </div>
                ) : null}
              </div>
              <TabsContent
                value="conversations"
                forceMount
                hidden={rightTab !== 'conversations'}
                className={cn(
                  'min-h-0 flex-1 overflow-auto p-3',
                  rightTab === 'conversations' ? 'block' : 'hidden',
                )}
              >
                <div className="flex flex-col gap-1.5">
                  {activeRuns.length > 0 && (
                    <p className="px-1 pb-1 text-xs text-muted-foreground">
                      {activeRuns.length === 1
                        ? '1 agente trabalhando agora'
                        : `${activeRuns.length} agentes trabalhando em paralelo`}
                    </p>
                  )}
                  {conversationRuns.map((run) => {
                    const isActive = activeRun(run)
                    return (
                      <div key={run.id} className="flex items-center gap-1">
                        <Button
                          variant={!selectedBot && run.id === selectedRun ? 'secondary' : 'ghost'}
                          className="h-auto min-w-0 flex-1 flex-col items-start gap-1.5 px-2.5 py-2 text-left"
                          onClick={() => {
                            setSelectedBotId(null)
                            selectRun(run.id)
                          }}
                        >
                          <span className="w-full truncate text-xs font-medium">{run.title}</span>
                          <span className="flex w-full items-center justify-between gap-2">
                            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <RunBadge run={run} />
                              {(run.queuedPrompts?.length ?? 0) > 0 && (
                                <Badge
                                  variant="outline"
                                  className="gap-1 text-[10px] tabular-nums"
                                >
                                  <ListOrdered data-icon="inline-start" />
                                  {run.queuedPrompts!.length} na fila
                                </Badge>
                              )}
                            </span>
                            <ProviderLogo provider={run.provider} side="left" />
                          </span>
                        </Button>
                        {isActive && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Cancelar ${run.title}`}
                                onClick={() =>
                                  void window.tera
                                    .call('cancelRun', { runId: run.id })
                                    .catch(reportError)
                                }
                              >
                                <Square />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="left">Cancelar execução</TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    )
                  })}
                  {conversationRuns.length === 0 && (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      Suas conversas aparecerão aqui.
                    </p>
                  )}
                </div>
              </TabsContent>
              <TabsContent
                value="agents"
                forceMount
                hidden={rightTab !== 'agents'}
                className={cn(
                  'min-h-0 flex-1 overflow-auto p-3',
                  rightTab === 'agents' ? 'block' : 'hidden',
                )}
              >
                <div className="flex flex-col gap-2">
                  {projectBots.map((bot) => {
                    const bRuns = runs.filter((r) => r.botId === bot.id)
                    const status = deriveBotVisualStatus(bot, bRuns)
                    const activeRoutines = bot.routines.filter((r) => r.enabled).length
                    const isSelected = selectedBot?.id === bot.id
                    return (
                      <div
                        key={bot.id}
                        className={cn(
                          'flex items-center gap-2 rounded-md border p-2 transition-colors',
                          isSelected ? 'border-primary/40 bg-secondary/60' : 'hover:bg-muted/40',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedBotId(bot.id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background">
                            <BloubAvatar
                              size={30}
                              shape={bot.avatar.shape}
                              color={bot.avatar.color}
                              expression={bot.avatar.expression}
                              state={botStatusToBloubState(status)}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-medium">{bot.name}</span>
                              {status === 'waiting' ? (
                                <Badge variant="destructive" className="h-4 px-1 text-[9px]">
                                  Pendente
                                </Badge>
                              ) : status === 'running' ? (
                                <Badge variant="default" className="h-4 px-1 text-[9px]">
                                  Rodando
                                </Badge>
                              ) : status === 'failed' ? (
                                <Badge variant="destructive" className="h-4 px-1 text-[9px]">
                                  Erro
                                </Badge>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="truncate">{bot.role || 'Bot do projeto'}</span>
                              {bot.routines.length > 0 ? (
                                <span className="flex shrink-0 items-center gap-1">
                                  <CalendarClock className="size-3" />
                                  {activeRoutines}/{bot.routines.length}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </button>
                        <Switch
                          checked={bot.enabled}
                          aria-label={`Ativar ou pausar ${bot.name}`}
                          onCheckedChange={(checked) =>
                            void window.tera
                              .call('setBotEnabled', { botId: bot.id, enabled: checked })
                              .catch(reportError)
                          }
                        />
                      </div>
                    )
                  })}
                  {projectBots.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-8 text-center">
                      <BloubAvatar
                        size={56}
                        shape="cercle"
                        color="creme"
                        expression="curieux"
                        frozenAt={1}
                      />
                      <p className="text-xs font-medium">Nenhum bot neste projeto</p>
                      <p className="max-w-56 text-[11px] text-muted-foreground">
                        Crie bots proativos com rotinas cron para revisar código, rodar testes ou
                        monitorar o projeto.
                      </p>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setEditingBot(null)
                          setBotEditorOpen(true)
                        }}
                      >
                        <Plus data-icon="inline-start" />
                        Criar primeiro bot
                      </Button>
                    </div>
                  ) : null}
                </div>
              </TabsContent>
              <TabsContent
                value="code"
                forceMount
                hidden={rightTab !== 'code'}
                className={cn(
                  'min-h-0 flex-1 overflow-hidden',
                  rightTab === 'code' ? 'flex flex-col' : 'hidden',
                )}
              >
                {codeMounted ? (
                  <Suspense
                    fallback={<Blank title="Abrindo arquivo" description="Carregando editor…" />}
                  >
                    <CodeEditor
                      context={{ projectId: project.id }}
                      label={project.name}
                      visible={active && rightOpen && rightTab === 'code'}
                      onDirty={handleCodeDirty}
                      requestedFile={selectedFile?.path}
                      requestedFileSeq={selectedFile?.seq}
                      hideExplorer
                      onOpenInNewTab={openInNewTab}
                      editorSettings={settings?.editor}
                    />
                  </Suspense>
                ) : null}
              </TabsContent>
              <TabsContent
                value="terminal"
                forceMount
                hidden={rightTab !== 'terminal'}
                className={cn(
                  'min-h-0 flex-1 overflow-hidden',
                  rightTab === 'terminal' ? 'flex flex-col' : 'hidden',
                )}
              >
                {terminalMounted ? (
                  <Suspense
                    fallback={
                      <Blank title="Abrindo terminal" description="Iniciando shell do projeto…" />
                    }
                  >
                    <TerminalPanel
                      project={project}
                      visible={active && rightOpen && rightTab === 'terminal'}
                      variant="sidebar"
                      terminalSettings={settings?.terminal}
                      onSessionCountChange={onTerminalSessionCountChange}
                    />
                  </Suspense>
                ) : null}
              </TabsContent>
            </Tabs>
          </ResizablePanel>
        </>
      )}
      <BotEditorDialog
        open={botEditorOpen}
        onOpenChange={setBotEditorOpen}
        projectId={project.id}
        bot={editingBot}
        providers={providers}
        settings={settings}
        onSaved={(saved) => {
          setSelectedBotId(saved.id)
          setRightTab('agents')
        }}
      />
      <CloneBotDialog
        open={Boolean(cloningBot)}
        onOpenChange={(open) => {
          if (!open) setCloningBot(null)
        }}
        bot={cloningBot}
        projects={projects.length > 0 ? projects : [project]}
        onCloned={(cloned) => {
          if (cloned.projectId === project.id) {
            setSelectedBotId(cloned.id)
            setRightTab('agents')
          }
        }}
      />
    </ResizablePanelGroup>
  )
}
