import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { FolderOpen, Plus, KanbanSquare, Settings2, PanelLeftIcon, GitFork, X } from 'lucide-react'
import { cn } from 'cn'
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import {
  SidebarProvider,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarInset,
  useSidebar,
} from '@/components/ui/sidebar'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Toaster } from '@/components/ui/sonner'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Blank, activeRun, reportError } from '@/components/common'
import { Tasks, TaskDialog } from '@/components/tasks'
import { StartRunDialog } from '@/components/agent'
import { Settings } from '@/components/settings'
import { ProviderQuotaIndicator } from '@/components/provider-quota'
import { Workspace } from '@/components/workspace'
import { GitHub } from '@/components/github'
import { toast } from 'sonner'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { NavigationContext, useOpenTab } from '@/lib/navigation'
import type { ProviderInfo, Run, Snapshot, TabTarget } from '../../shared/types'

const CodeEditor = lazy(() => import('@/components/code-editor'))
const viewLabels = {
  workspace: '',
  tasks: 'Tarefas',
  project: 'Projeto',
  settings: 'Configurações',
  github: 'GitHub',
  file: 'Arquivo',
  task: 'Tarefa',
  startRun: 'Nova execução',
}
type AppTab = TabTarget & { id: string; dirty?: boolean }
function tabTitle(tab: AppTab, snapshot?: Snapshot) {
  const project = snapshot?.projects.find((p) => p.id === tab.projectId)
  const run = snapshot?.runs.find((r) => r.id === tab.runId)
  const label =
    tab.view === 'file' && tab.path
      ? tab.path.split(/[\\/]/).pop()
      : (run?.title ?? viewLabels[tab.view])
  if (tab.view === 'workspace') return project?.name ?? 'Novo projeto'
  return `${label}${project && ['file', 'task', 'startRun'].includes(tab.view) ? ` — ${project.name}` : ''}`
}

function Brand() {
  const { state, toggleSidebar } = useSidebar()
  const label = state === 'collapsed' ? 'Expandir barra lateral' : 'Recolher barra lateral'
  return (
    <header
      className={cn(
        'group/logo absolute left-0 top-0 z-20 flex h-16 items-center border-b border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-linear',
        state === 'collapsed'
          ? 'w-14 justify-center'
          : 'w-[calc(3.5rem+var(--sidebar-width))] px-4',
      )}
    >
      {state === 'collapsed' ? (
        <img
          src="./tera-icon-e.png"
          alt="Tera"
          className="size-7 object-contain transition-opacity group-hover/logo:opacity-0 group-focus-within/logo:opacity-0"
        />
      ) : (
        <img src="./tera-wordmark-transparent.png" alt="Tera" className="h-7 w-36 object-contain" />
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={(event) => {
              toggleSidebar()
              event.currentTarget.blur()
            }}
            aria-label={label}
            className={cn(
              'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              state === 'collapsed'
                ? 'absolute inset-0 size-full rounded-none opacity-0 group-hover/logo:opacity-100 focus-visible:opacity-100'
                : 'ml-auto shrink-0',
            )}
          >
            <PanelLeftIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    </header>
  )
}
export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [{ tabs, activeId }, setNavigation] = useState<{ tabs: AppTab[]; activeId: string }>({
    tabs: [],
    activeId: '',
  })
  const tabListRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabListRef.current
      ?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])
  const activeTab = tabs.find((tab) => tab.id === activeId)
  const {
    view,
    projectId,
    runId: selectedRun,
  } = activeTab ?? { view: undefined, projectId: undefined, runId: undefined }
  const dirty = tabs.some((tab) => tab.dirty)
  const [closingTab, setClosingTab] = useState<string>()
  const openTab = useCallback((target: TabTarget) => {
    const tab = { ...target, id: crypto.randomUUID() }
    setNavigation((current) => ({ tabs: [...current.tabs, tab], activeId: tab.id }))
  }, [])
  const updateTab = useCallback((id: string, patch: Partial<AppTab>) => {
    setNavigation((current) => ({
      ...current,
      tabs: current.tabs.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)),
    }))
  }, [])
  const closeTab = useCallback((id: string) => {
    setNavigation((current) => {
      const index = current.tabs.findIndex((tab) => tab.id === id)
      const remaining = current.tabs.filter((tab) => tab.id !== id)
      return {
        tabs: remaining,
        activeId:
          current.activeId === id
            ? (remaining[Math.max(0, index - 1)]?.id ?? '')
            : current.activeId,
      }
    })
  }, [])
  function requestCloseTab(id: string) {
    if (tabs.find((tab) => tab.id === id)?.dirty) setClosingTab(id)
    else closeTab(id)
  }
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [checking, setChecking] = useState(false)
  const [closing, setClosing] = useState(false)
  const [startupError, setStartupError] = useState('')
  const prevRunStatusesRef = useRef<Map<string, Run['status']> | null>(null)
  const focusRef = useRef({ view, projectId, selectedRun, dirty })
  focusRef.current = { view, projectId, selectedRun, dirty }
  const openRun = useCallback(
    (run: Run) => {
      openTab({ view: 'workspace', projectId: run.projectId, runId: run.id })
    },
    [openTab],
  )
  const refreshProviders = useCallback(() => {
    setChecking(true)
    void window.tera
      .call('providers', undefined)
      .then(setProviders)
      .catch(reportError)
      .finally(() => setChecking(false))
  }, [])
  useEffect(() => {
    const refresh = () =>
      window.tera
        .call('snapshot', undefined)
        .then((s) => {
          setSnapshot(s)
        })
        .catch((error) => setStartupError(String(error)))
    void refresh()
    refreshProviders()
    return window.tera.onChange((event) => {
      if (event.type !== 'files') void refresh()
    })
  }, [refreshProviders])
  useEffect(() => {
    if (!snapshot) return
    const prev = prevRunStatusesRef.current
    const next = new Map<string, Run['status']>()
    for (const run of snapshot.runs) {
      next.set(run.id, run.status)
      if (!prev) continue
      const previousStatus = prev.get(run.id)
      if (!previousStatus || previousStatus === run.status) continue
      const {
        view: currentView,
        projectId: currentProjectId,
        selectedRun: currentRun,
      } = focusRef.current
      const isFocused =
        currentView === 'workspace' && currentProjectId === run.projectId && currentRun === run.id
      if (isFocused) continue
      if (run.status === 'waiting') {
        toast.warning(`Permissão pendente: ${run.title}`, {
          action: { label: 'Abrir', onClick: () => openRun(run) },
        })
      } else if (
        run.status === 'completed' &&
        ['starting', 'running', 'waiting'].includes(previousStatus)
      ) {
        toast.success(`Conversa concluída: ${run.title}`, {
          action: { label: 'Abrir', onClick: () => openRun(run) },
        })
      } else if (
        run.status === 'failed' &&
        ['starting', 'running', 'waiting'].includes(previousStatus)
      ) {
        toast.error(`Conversa falhou: ${run.title}`, {
          action: { label: 'Ver', onClick: () => openRun(run) },
        })
      }
    }
    prevRunStatusesRef.current = next
  }, [snapshot, openRun])
  useEffect(
    () =>
      window.tera.onCloseRequested(() => {
        if (dirty || snapshot?.runs.some(activeRun)) setClosing(true)
        else window.tera.confirmClose()
      }),
    [dirty, snapshot],
  )
  function navigate(view: TabTarget['view']) {
    openTab({ view })
  }
  async function openProject() {
    try {
      const p = await window.tera.call('openProject', undefined)
      if (p) openTab({ view: 'workspace', projectId: p.id })
    } catch (error) {
      reportError(error)
    }
  }
  function chooseProject(id: string) {
    openTab({ view: 'workspace', projectId: id })
  }
  useEffect(() => {
    document.title = activeTab ? `${tabTitle(activeTab, snapshot)} — Tera` : 'Tera'
  }, [activeTab, snapshot])
  return (
    <NavigationContext.Provider value={openTab}>
      <TooltipProvider>
        <SidebarProvider>
          <Brand />
          <nav
            aria-label="Navegação principal"
            className="mt-16 flex h-[calc(100svh-4rem)] w-14 shrink-0 flex-col items-center gap-2 border-r bg-sidebar py-3 text-sidebar-foreground"
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={view === 'tasks' ? 'secondary' : 'ghost'}
                  size="icon-lg"
                  aria-label="Tarefas"
                  onClick={() => navigate('tasks')}
                >
                  <KanbanSquare />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Tarefas</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={view === 'github' ? 'secondary' : 'ghost'}
                  size="icon-lg"
                  aria-label="GitHub"
                  onClick={() => navigate('github')}
                >
                  <GitFork />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">GitHub</TooltipContent>
            </Tooltip>
            <div className="mt-auto flex flex-col items-center gap-1">
              {(['codex', 'antigravity'] as const).map((provider) => (
                <ProviderQuotaIndicator
                  key={provider}
                  provider={provider}
                  connected={Boolean(providers.find((p) => p.provider === provider)?.connected)}
                  revision={JSON.stringify(snapshot?.settings)}
                />
              ))}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant={view === 'settings' ? 'secondary' : 'ghost'}
                    size="icon-lg"
                    aria-label="Configurações"
                    onClick={() => navigate('settings')}
                  >
                    <Settings2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Configurações</TooltipContent>
              </Tooltip>
            </div>
          </nav>
          <Sidebar
            collapsible="offcanvas"
            className="!left-14 !top-16 !h-[calc(100svh-4rem)] group-data-[collapsible=offcanvas]:!left-[-16rem]"
          >
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>PROJETOS</SidebarGroupLabel>
                <SidebarGroupAction
                  title="Abrir projeto"
                  aria-label="Abrir projeto"
                  onClick={() => void openProject()}
                >
                  <Plus />
                </SidebarGroupAction>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {snapshot?.projects.map((p) => (
                      <SidebarMenuItem key={p.id}>
                        <SidebarMenuButton
                          isActive={projectId === p.id && view === 'workspace'}
                          onClick={() => chooseProject(p.id)}
                          tooltip={p.name}
                        >
                          <FolderOpen />
                          <span>{p.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                    <SidebarMenuItem>
                      <SidebarMenuButton tooltip="Abrir projeto" onClick={() => void openProject()}>
                        <Plus />
                        <span>Abrir projeto</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                  {!snapshot?.projects.length && (
                    <p className="px-2 py-3 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                      Abra uma pasta para começar.
                    </p>
                  )}
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <SidebarInset className="h-svh min-w-0 overflow-hidden">
            {tabs.length > 0 ? (
              <Tabs
                value={activeId}
                onValueChange={(activeId) => setNavigation((current) => ({ ...current, activeId }))}
                className="min-h-0 flex-1 gap-0"
              >
                <div className="flex shrink-0 items-center gap-2 border-b px-2 py-1">
                  <ScrollArea className="h-11 min-w-0 flex-1">
                    <TabsList ref={tabListRef} aria-label="Abas abertas" variant="line">
                      {tabs.map((tab) => (
                        <div key={tab.id} className="flex shrink-0 items-center gap-1">
                          <TabsTrigger
                            value={tab.id}
                            className="max-w-64"
                            title={tabTitle(tab, snapshot)}
                          >
                            <span className="truncate">
                              {tabTitle(tab, snapshot)}
                              {tab.dirty ? ' •' : ''}
                            </span>
                          </TabsTrigger>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Fechar aba ${tabTitle(tab, snapshot)}`}
                            onClick={() => requestCloseTab(tab.id)}
                          >
                            <X />
                          </Button>
                        </div>
                      ))}
                    </TabsList>
                    <ScrollBar orientation="horizontal" />
                  </ScrollArea>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Nova aba"
                    onClick={() => void openProject()}
                  >
                    <Plus />
                  </Button>
                </div>
                {tabs.map((tab) => (
                  <TabsContent
                    key={tab.id}
                    value={tab.id}
                    forceMount
                    hidden={tab.id !== activeId}
                    className={cn(
                      'min-h-0 flex-1 flex-col',
                      tab.id === activeId ? 'flex' : 'hidden',
                    )}
                  >
                    <TabPane
                      tab={tab}
                      active={tab.id === activeId}
                      snapshot={snapshot}
                      providers={providers}
                      checking={checking}
                      startupError={startupError}
                      refreshProviders={refreshProviders}
                      updateTab={updateTab}
                      closeTab={closeTab}
                      openProject={openProject}
                    />
                  </TabsContent>
                ))}
              </Tabs>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <Blank title="Abra um projeto" description="Escolha uma pasta para começar.">
                  <Button onClick={() => void openProject()}>
                    <FolderOpen data-icon="inline-start" />
                    Abrir pasta
                  </Button>
                </Blank>
              </div>
            )}
          </SidebarInset>
        </SidebarProvider>
        <Dialog open={closing} onOpenChange={setClosing}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Fechar Tera?</DialogTitle>
              <DialogDescription>
                {dirty ? 'Edições não salvas serão descartadas. ' : ''}
                {snapshot?.runs.some(activeRun)
                  ? 'Conversas ativas serão interrompidas; o histórico será preservado.'
                  : ''}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setClosing(false)}>
                Continuar trabalhando
              </Button>
              <Button variant="destructive" onClick={() => window.tera.confirmClose()}>
                Fechar aplicativo
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={!!closingTab} onOpenChange={(open) => !open && setClosingTab(undefined)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Fechar aba sem salvar?</DialogTitle>
              <DialogDescription>
                As alterações não salvas desta aba serão descartadas.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setClosingTab(undefined)}>
                Continuar editando
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (closingTab) closeTab(closingTab)
                  setClosingTab(undefined)
                }}
              >
                Descartar e fechar aba
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Toaster theme="dark" richColors />
      </TooltipProvider>
    </NavigationContext.Provider>
  )
}

function TabPane({
  tab,
  active,
  snapshot,
  providers,
  checking,
  startupError,
  refreshProviders,
  updateTab,
  closeTab,
  openProject,
}: {
  tab: AppTab
  active: boolean
  snapshot?: Snapshot
  providers: ProviderInfo[]
  checking: boolean
  startupError: string
  refreshProviders: () => void
  updateTab: (id: string, patch: Partial<AppTab>) => void
  closeTab: (id: string) => void
  openProject: () => Promise<void>
}) {
  const openTab = useOpenTab()
  const { view, projectId = '', runId: selectedRun, dirty } = tab
  const project = snapshot?.projects.find((p) => p.id === projectId)
  const tasks = snapshot?.tasks.filter((t) => t.projectId === projectId) ?? []
  const runs = snapshot?.runs.filter((r) => r.projectId === projectId) ?? []
  const task = snapshot?.tasks.find((item) => item.id === tab.taskId)
  const totalActiveRuns = snapshot?.runs.filter(activeRun).length ?? 0
  const setDirty = useCallback(
    (dirty: boolean) => updateTab(tab.id, { dirty }),
    [tab.id, updateTab],
  )
  function startNewConversation() {
    openTab({ view: 'workspace', projectId })
  }
  function openRun(run: Run) {
    openTab({ view: 'workspace', projectId: run.projectId, runId: run.id })
  }
  return (
    <>
      {view !== 'workspace' ? (
        <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
          <span className="truncate text-sm font-medium">{viewLabels[view]}</span>
          {['tasks', 'github', 'project'].includes(view) ? (
            <Select
              value={projectId}
              onValueChange={(id) => {
                updateTab(tab.id, { projectId: id })
              }}
            >
              <SelectTrigger aria-label="Selecionar projeto" className="w-64">
                <SelectValue placeholder="Selecione um projeto" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {snapshot?.projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : project ? (
            <span className="truncate text-sm text-muted-foreground">{project.name}</span>
          ) : null}
        </header>
      ) : null}
      {view === 'workspace' && project ? (
        <div className="flex h-11 shrink-0 items-center justify-end border-b px-3">
          <Button size="sm" variant="outline" onClick={startNewConversation}>
            <Plus data-icon="inline-start" />
            Nova conversa
          </Button>
        </div>
      ) : null}
      <main
        className={cn(
          'min-h-0 flex-1',
          view === 'workspace' || view === 'file' ? 'overflow-hidden' : 'overflow-auto',
        )}
      >
        {startupError ? (
          <Alert variant="destructive">
            <AlertTitle>Falha ao carregar dados</AlertTitle>
            <AlertDescription>{startupError}</AlertDescription>
          </Alert>
        ) : !snapshot ? (
          <Blank title="Iniciando Tera" description="Carregando seu projeto…" />
        ) : view === 'settings' ? (
          <Settings
            settings={snapshot.settings}
            providers={providers}
            refresh={refreshProviders}
            checking={checking}
          />
        ) : !project ? (
          <Blank
            title={
              view === 'workspace' || !snapshot.projects.length
                ? 'Abra um projeto'
                : 'Selecione um projeto'
            }
            description={
              view === 'workspace' || !snapshot.projects.length
                ? 'Escolha uma pasta para começar.'
                : 'Use o seletor acima. A escolha vale somente para esta aba.'
            }
          >
            <Button onClick={() => void openProject()}>
              <FolderOpen data-icon="inline-start" />
              Abrir pasta
            </Button>
          </Blank>
        ) : view === 'task' ? (
          <TaskDialog
            projectId={projectId}
            task={task}
            initialDate={tab.dueDate ?? ''}
            close={() => closeTab(tab.id)}
          />
        ) : view === 'startRun' ? (
          <StartRunDialog
            project={project}
            task={task}
            providers={providers}
            close={() => closeTab(tab.id)}
            onStarted={openRun}
          />
        ) : view === 'file' ? (
          <Suspense fallback={<Blank title="Abrindo arquivo" description="Carregando editor…" />}>
            <CodeEditor
              context={{ projectId }}
              label={project.name}
              visible={active}
              onDirty={setDirty}
              requestedFile={tab.path ?? undefined}
              hideExplorer={!!tab.path}
            />
          </Suspense>
        ) : view === 'workspace' ? (
          <Workspace
            key={project.id}
            project={project}
            runs={runs}
            selectedRun={selectedRun}
            selectRun={(id) => openTab({ view: 'workspace', projectId, runId: id })}
            onStarted={(runId) => updateTab(tab.id, { runId })}
            newConversation={0}
            onNewConversation={startNewConversation}
            providers={providers}
          />
        ) : view === 'github' ? (
          <GitHub key={project.id} project={project} active={runs.some(activeRun)} />
        ) : view === 'tasks' ? (
          <Tasks
            key={projectId}
            projectId={projectId}
            tasks={tasks}
            onRun={(task) => openTab({ view: 'startRun', projectId, taskId: task.id })}
          />
        ) : (
          <Blank
            title="Projeto"
            description="Gestão do projeto e pull requests serão desenvolvidos nesta área."
          />
        )}
      </main>
      <footer className="flex h-7 shrink-0 items-center justify-between border-t px-4 text-[11px] text-muted-foreground">
        <span className="truncate">{project?.path ?? ''}</span>
        <span className="flex shrink-0 items-center gap-3">
          {totalActiveRuns > 0 && (
            <span>
              {totalActiveRuns === 1
                ? '1 conversa em execução'
                : `${totalActiveRuns} conversas em execução`}
            </span>
          )}
          <span>{dirty ? 'Há arquivos não salvos' : 'Dados locais'}</span>
        </span>
      </footer>
    </>
  )
}
