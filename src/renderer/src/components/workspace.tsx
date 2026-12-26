import { useOpenTab } from '@/lib/navigation'
import { useEffect, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  File,
  Folder,
  PanelLeftIcon,
  PanelRightIcon,
  Plus,
  Search,
  ShieldAlert,
  Square,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { RunBadge, activeRun, reportError } from './common'
import { AgentChat } from './agent'
import { defaultModelSelection, isValidModelSelection, type ModelSelection } from './model-selector'
import { PromptComposer } from './prompt-composer'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import type { Autonomy, FileEntry, Project, ProviderInfo, Run } from '../../../shared/types'

function Files({
  projectId,
  path = '',
  choose,
  version,
}: {
  projectId: string
  path?: string
  choose: (path: string) => void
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
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start gap-2 px-2 font-normal"
            onClick={() =>
              entry.directory
                ? setExpanded((s) => ({ ...s, [entry.path]: !s[entry.path] }))
                : choose(entry.path)
            }
          >
            {entry.directory ? (
              expanded[entry.path] ? (
                <ChevronDown />
              ) : (
                <ChevronRight />
              )
            ) : (
              <span className="size-4" />
            )}
            {entry.directory ? <Folder /> : <File />}
            <span className="truncate">{entry.name}</span>
          </Button>
          {entry.directory && expanded[entry.path] && (
            <div className="pl-4">
              <Files projectId={projectId} path={entry.path} choose={choose} version={version} />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

export function Workspace({
  project,
  runs,
  selectedRun,
  selectRun,
  onStarted,
  providers,
  newConversation,
  onNewConversation,
}: {
  project: Project
  runs: Run[]
  selectedRun?: string
  onStarted: (id: string) => void
  selectRun: (id: string) => void
  providers: ProviderInfo[]
  newConversation: number
  onNewConversation: () => void
}) {
  const openTab = useOpenTab()
  const [filesOpen, setFilesOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FileEntry[]>([])
  const [version, setVersion] = useState(0)
  const [prompt, setPrompt] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [selection, setSelection] = useState<ModelSelection | null>(() =>
    defaultModelSelection(providers),
  )
  const [autonomy, setAutonomy] = useState<Autonomy>('approve')
  const [starting, setStarting] = useState(false)
  const effectiveSelection = isValidModelSelection(selection, providers)
    ? selection
    : defaultModelSelection(providers)
  useEffect(() => {
    setPrompt('')
  }, [newConversation])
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
    openTab({ view: 'file', projectId: project.id, path })
  }

  async function startConversation() {
    if (!prompt.trim() || starting || !effectiveSelection) return
    setStarting(true)
    try {
      const run = await window.tera.call('startRun', {
        projectId: project.id,
        provider: effectiveSelection.provider,
        model: effectiveSelection.model,
        effort: effectiveSelection.effort,
        autonomy,
        prompt,
      })
      setPrompt('')
      onStarted(run.id)
    } catch (error) {
      reportError(error)
    } finally {
      setStarting(false)
    }
  }
  const current = runs.find((run) => run.id === selectedRun)
  const activeRuns = runs.filter(activeRun)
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
                    <Button
                      key={entry.path}
                      variant="ghost"
                      size="sm"
                      className="w-full justify-start"
                      onClick={() => open(entry.path)}
                    >
                      <File data-icon="inline-start" />
                      <span className="truncate">{entry.path}</span>
                    </Button>
                  ))
                ) : (
                  <Files projectId={project.id} choose={open} version={version} />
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
                onClick={() => setRightOpen((current) => !current)}
              >
                <PanelRightIcon />
              </Button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col">
            {current ? (
              <AgentChat
                key={current.id}
                runId={current.id}
                providers={providers}
                draft={drafts[current.id] ?? ''}
                onDraftChange={(value) => setDrafts((prev) => ({ ...prev, [current.id]: value }))}
                onCode={() => {
                  openTab({ view: 'file', projectId: project.id })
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
                    providers={providers}
                    modelValue={effectiveSelection}
                    onModelChange={setSelection}
                    autonomy={autonomy}
                    onAutonomyChange={setAutonomy}
                    submitting={starting}
                    submitDisabled={!effectiveSelection}
                  />
                  <p className="text-center text-xs text-muted-foreground">
                    {providers.some((item) => item.connected)
                      ? autonomy === 'autonomous'
                        ? 'Enter para enviar · Shift + Enter para nova linha · Acesso completo ativo no projeto.'
                        : 'Enter para enviar · Shift + Enter para nova linha · A IA pedirá permissão antes de editar ou executar comandos.'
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
            <Tabs value="conversations" className="flex h-full min-h-0 flex-col gap-0">
              <div className="flex h-10 shrink-0 items-center justify-between border-b px-3">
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
                </TabsList>
                {
                  <Button size="xs" variant="outline" onClick={onNewConversation}>
                    <Plus data-icon="inline-start" />
                    Nova
                  </Button>
                }
              </div>
              <TabsContent value="conversations" className="min-h-0 flex-1 overflow-auto p-3">
                <div className="flex flex-col gap-1.5">
                  {activeRuns.length > 0 && (
                    <p className="px-1 pb-1 text-xs text-muted-foreground">
                      {activeRuns.length === 1
                        ? '1 agente trabalhando agora'
                        : `${activeRuns.length} agentes trabalhando em paralelo`}
                    </p>
                  )}
                  {runs.map((run) => {
                    const isActive = activeRun(run)
                    return (
                      <div key={run.id} className="flex items-center gap-1">
                        <Button
                          variant={run.id === selectedRun ? 'secondary' : 'ghost'}
                          className="h-auto min-w-0 flex-1 flex-col items-start gap-1.5 px-2.5 py-2 text-left"
                          onClick={() => selectRun(run.id)}
                        >
                          <span className="w-full truncate text-xs font-medium">{run.title}</span>
                          <span className="flex w-full items-center justify-between gap-2">
                            <RunBadge run={run} />
                            <span className="truncate text-[11px] text-muted-foreground">
                              {run.provider === 'codex' ? 'Codex' : 'Antigravity'}
                            </span>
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
                  {runs.length === 0 && (
                    <p className="py-4 text-center text-xs text-muted-foreground">
                      Suas conversas aparecerão aqui.
                    </p>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  )
}
