import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal as XTerm, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import {
  ChevronDown,
  Eraser,
  Maximize2,
  Minimize2,
  Plus,
  RotateCw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import { cn } from 'cn'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { ScrollArea, ScrollBar } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { reportError } from './common'
import { DEFAULT_TERMINAL_SETTINGS } from '../../../shared/settings'
import type {
  Project,
  TerminalProfile,
  TerminalSession,
  TerminalSettings,
} from '../../../shared/types'

const TERMINAL_THEME: ITheme = {
  background: '#0a0a0a',
  foreground: '#fafafa',
  cursor: '#fafafa',
  cursorAccent: '#0a0a0a',
  selectionBackground: '#404040',
  selectionForeground: '#fafafa',
  black: '#171717',
  red: '#f87171',
  green: '#4ade80',
  yellow: '#facc15',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#22d3ee',
  white: '#e5e5e5',
  brightBlack: '#737373',
  brightRed: '#fca5a5',
  brightGreen: '#86efac',
  brightYellow: '#fde047',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#67e8f9',
  brightWhite: '#ffffff',
}

interface TerminalCanvasProps {
  session: TerminalSession
  active: boolean
  visible: boolean
  clearNonce: number
  terminalSettings: TerminalSettings
  onRestart: (session: TerminalSession) => void
}

function TerminalCanvas({
  session,
  active,
  visible,
  clearNonce,
  terminalSettings,
  onRestart,
}: TerminalCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const lastSizeRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 })
  const clearNonceRef = useRef(clearNonce)
  const settingsRef = useRef(terminalSettings)
  settingsRef.current = terminalSettings

  const syncFit = useCallback(() => {
    const term = termRef.current
    const fit = fitRef.current
    const container = containerRef.current
    if (!term || !fit || !container) return
    if (container.clientWidth === 0 || container.clientHeight === 0) return
    try {
      fit.fit()
      const { cols, rows } = term
      if (
        cols >= 10 &&
        rows >= 4 &&
        (cols !== lastSizeRef.current.cols || rows !== lastSizeRef.current.rows)
      ) {
        lastSizeRef.current = { cols, rows }
        void window.tera.call('terminalResize', { terminalId: session.id, cols, rows }).catch(() => {
          /* Ignore resize errors if terminal exited. */
        })
      }
    } catch {
      /* Ignore fit errors during panel collapse transitions. */
    }
  }, [session.id])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const initialPrefs = settingsRef.current
    const term = new XTerm({
      theme: TERMINAL_THEME,
      cursorBlink: initialPrefs.cursorBlink,
      cursorStyle: initialPrefs.cursorStyle,
      fontFamily: initialPrefs.fontFamily,
      fontSize: initialPrefs.fontSize,
      lineHeight: initialPrefs.lineHeight,
      scrollback: initialPrefs.scrollback,
      allowProposedApi: false,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(container)

    termRef.current = term
    fitRef.current = fit

    const selectionDisposable = term.onSelectionChange(() => {
      if (!settingsRef.current.copyOnSelection) return
      const selected = term.getSelection()
      if (selected) {
        void navigator.clipboard.writeText(selected).catch(() => {})
      }
    })

    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true

      // Let Ctrl+` (or Ctrl+' on ABNT2) toggle the terminal panel globally.
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'Backquote') {
        return false
      }

      // Copy selection according to ctrlCBehavior; otherwise let Ctrl+C send SIGINT.
      if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'c') {
        const shouldCopy =
          event.shiftKey ||
          (settingsRef.current.ctrlCBehavior === 'smart' && term.hasSelection())
        if (shouldCopy) {
          const selected = term.getSelection()
          if (selected) {
            void navigator.clipboard.writeText(selected).catch(() => {})
            term.clearSelection()
          }
          return false
        }
      }

      // Paste with Ctrl+V or Ctrl+Shift+V.
      if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'v') {
        void navigator.clipboard
          .readText()
          .then((text) => {
            if (text) {
              void window.tera.call('terminalWrite', { terminalId: session.id, data: text })
            }
          })
          .catch(() => {})
        return false
      }

      return true
    })

    const dataDisposable = term.onData((data) => {
      void window.tera.call('terminalWrite', { terminalId: session.id, data }).catch(() => {
        /* Session may have exited. */
      })
    })

    let disposed = false
    let bufferedReady = false
    const pendingChunks: string[] = []

    const offTerminal = window.tera.onTerminalEvent((event) => {
      if (event.terminalId !== session.id) return
      if (event.type === 'data') {
        if (bufferedReady) {
          term.write(event.data)
        } else {
          pendingChunks.push(event.data)
        }
      }
    })

    void window.tera
      .call('terminalBuffer', { terminalId: session.id })
      .then((initial) => {
        if (disposed) return
        if (initial) term.write(initial)
        for (const chunk of pendingChunks) {
          term.write(chunk)
        }
        pendingChunks.length = 0
        bufferedReady = true
      })
      .catch(() => {
        bufferedReady = true
      })

    const observer = new ResizeObserver(() => {
      requestAnimationFrame(() => syncFit())
    })
    observer.observe(container)

    requestAnimationFrame(() => {
      syncFit()
      if (active && visible) term.focus()
    })

    return () => {
      disposed = true
      observer.disconnect()
      offTerminal()
      selectionDisposable.dispose()
      dataDisposable.dispose()
      term.dispose()
      termRef.current = null
      fitRef.current = null
      lastSizeRef.current = { cols: 0, rows: 0 }
    }
  }, [session.id])

  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.fontFamily = terminalSettings.fontFamily
    term.options.fontSize = terminalSettings.fontSize
    term.options.lineHeight = terminalSettings.lineHeight
    term.options.cursorStyle = terminalSettings.cursorStyle
    term.options.cursorBlink = terminalSettings.cursorBlink
    term.options.scrollback = terminalSettings.scrollback
    requestAnimationFrame(() => syncFit())
  }, [
    terminalSettings.fontFamily,
    terminalSettings.fontSize,
    terminalSettings.lineHeight,
    terminalSettings.cursorStyle,
    terminalSettings.cursorBlink,
    terminalSettings.scrollback,
    syncFit,
  ])

  useEffect(() => {
    if (clearNonce === clearNonceRef.current) return
    clearNonceRef.current = clearNonce
    termRef.current?.clear()
  }, [clearNonce])

  useEffect(() => {
    if (!active || !visible) return
    const frame = requestAnimationFrame(() => {
      syncFit()
      termRef.current?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [active, visible, syncFit])

  return (
    <div
      className={cn(
        'relative flex h-full min-h-0 w-full flex-col bg-background',
        active ? 'flex' : 'hidden',
      )}
    >
      <div
        ref={containerRef}
        className="min-h-0 flex-1 overflow-hidden px-2.5 py-2"
        onMouseDown={() => termRef.current?.focus()}
      />
      {session.status === 'exited' ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
          <span>
            Processo encerrado{typeof session.exitCode === 'number' ? ` (código ${session.exitCode})` : ''}.
          </span>
          <Button size="xs" variant="outline" onClick={() => onRestart(session)}>
            <RotateCw data-icon="inline-start" />
            Reiniciar
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export interface TerminalPanelProps {
  project: Project
  visible: boolean
  variant?: 'panel' | 'sidebar'
  maximized?: boolean
  terminalSettings?: TerminalSettings
  onToggleMaximize?: () => void
  onClose?: () => void
  onSessionCountChange?: (count: number) => void
}

export default function TerminalPanel({
  project,
  visible,
  variant = 'panel',
  maximized = false,
  terminalSettings,
  onToggleMaximize,
  onClose,
  onSessionCountChange,
}: TerminalPanelProps) {
  const effectiveTerminalSettings = terminalSettings ?? DEFAULT_TERMINAL_SETTINGS
  const isSidebar = variant === 'sidebar'
  const [profiles, setProfiles] = useState<TerminalProfile[]>([])
  const [sessions, setSessions] = useState<TerminalSession[]>([])
  const [activeId, setActiveId] = useState('')
  const [creating, setCreating] = useState(false)
  const [clearNonces, setClearNonces] = useState<Record<string, number>>({})
  const autoCreatedRef = useRef(false)

  useEffect(() => {
    onSessionCountChange?.(sessions.length)
  }, [sessions.length, onSessionCountChange])

  const createSession = useCallback(
    async (profileId?: string) => {
      setCreating(true)
      try {
        const created = await window.tera.call('terminalCreate', {
          projectId: project.id,
          profileId,
          cols: 100,
          rows: 24,
        })
        setSessions((current) => [...current, created])
        setActiveId(created.id)
      } catch (error) {
        reportError(error)
      } finally {
        setCreating(false)
      }
    },
    [project.id],
  )

  useEffect(() => {
    let active = true
    autoCreatedRef.current = false
    void Promise.all([
      window.tera.call('terminalProfiles', undefined),
      window.tera.call('terminalList', { projectId: project.id }),
    ])
      .then(([loadedProfiles, loadedSessions]) => {
        if (!active) return
        setProfiles(loadedProfiles)
        setSessions(loadedSessions)
        if (loadedSessions.length > 0) {
          setActiveId((current) =>
            loadedSessions.some((item) => item.id === current) ? current : loadedSessions[0].id,
          )
        } else {
          setActiveId('')
        }
      })
      .catch(reportError)
    return () => {
      active = false
    }
  }, [project.id])

  useEffect(() => {
    if (!visible || creating || autoCreatedRef.current) return
    if (sessions.length === 0 && profiles.length > 0) {
      autoCreatedRef.current = true
      void createSession()
    }
  }, [visible, creating, sessions.length, profiles.length, createSession])

  useEffect(() => {
    return window.tera.onTerminalEvent((event) => {
      if (event.type !== 'exit') return
      setSessions((current) =>
        current.map((session) =>
          session.id === event.terminalId
            ? { ...session, status: 'exited', exitCode: event.exitCode }
            : session,
        ),
      )
    })
  }, [])

  const killSession = useCallback(async (terminalId: string) => {
    try {
      await window.tera.call('terminalKill', { terminalId })
      setSessions((current) => {
        const index = current.findIndex((item) => item.id === terminalId)
        const remaining = current.filter((item) => item.id !== terminalId)
        setActiveId((currentActive) =>
          currentActive === terminalId
            ? (remaining[Math.max(0, index - 1)]?.id ?? '')
            : currentActive,
        )
        return remaining
      })
    } catch (error) {
      reportError(error)
    }
  }, [])

  const clearSession = useCallback((terminalId: string) => {
    setClearNonces((current) => ({ ...current, [terminalId]: (current[terminalId] ?? 0) + 1 }))
    void window.tera.call('terminalClear', { terminalId }).catch(() => {})
  }, [])

  const restartSession = useCallback(
    async (session: TerminalSession) => {
      await killSession(session.id)
      await createSession(session.profileId)
    },
    [killSession, createSession],
  )

  const activeSession = sessions.find((item) => item.id === activeId) ?? sessions[0]

  return (
    <section
      aria-label="Painel do terminal"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b bg-card/40 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
          {isSidebar ? (
            <span className="truncate text-xs font-medium text-muted-foreground">
              {activeSession ? activeSession.title : 'Terminal'}
            </span>
          ) : (
            <>
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Terminal
              </span>
              {sessions.length > 0 ? (
                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                  {sessions.length}
                </Badge>
              ) : null}
              {activeSession ? (
                <span className="truncate text-xs text-muted-foreground">
                  — {activeSession.title}
                </span>
              ) : null}
            </>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Novo terminal"
                disabled={creating}
                onClick={() => void createSession()}
              >
                {creating ? <Spinner /> : <Plus />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">Novo terminal</TooltipContent>
          </Tooltip>
          {profiles.length > 1 ? (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Escolher perfil de terminal"
                      disabled={creating}
                    >
                      <ChevronDown />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="top">Perfis de shell</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  {profiles.map((profile) => (
                    <DropdownMenuItem
                      key={profile.id}
                      onSelect={() => void createSession(profile.id)}
                    >
                      <Terminal />
                      <span>{profile.name}</span>
                      {profile.isDefault ? (
                        <Badge variant="secondary" className="ml-auto h-4 px-1 text-[10px]">
                          Padrão
                        </Badge>
                      ) : null}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {activeSession ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Limpar terminal"
                    onClick={() => clearSession(activeSession.id)}
                  >
                    <Eraser />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Limpar saída</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Encerrar terminal ativo"
                    onClick={() => void killSession(activeSession.id)}
                  >
                    <Trash2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Encerrar terminal</TooltipContent>
              </Tooltip>
            </>
          ) : null}
          {onToggleMaximize || onClose ? (
            <>
              <Separator orientation="vertical" className="mx-1 h-4" />
              {onToggleMaximize ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={maximized ? 'Restaurar tamanho do painel' : 'Maximizar painel'}
                      onClick={onToggleMaximize}
                    >
                      {maximized ? <Minimize2 /> : <Maximize2 />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {maximized ? 'Restaurar altura' : 'Maximizar painel'}
                  </TooltipContent>
                </Tooltip>
              ) : null}
              {onClose ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Ocultar terminal"
                      onClick={onClose}
                    >
                      <X />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">Ocultar painel (Ctrl + `)</TooltipContent>
                </Tooltip>
              ) : null}
            </>
          ) : null}
        </div>
      </header>
      {isSidebar && sessions.length > 1 ? (
        <div className="shrink-0 border-b bg-card/20">
          <ScrollArea className="w-full">
            <div className="flex items-center gap-1 px-2 py-1">
              {sessions.map((session, index) => {
                const isSelected = session.id === activeSession?.id
                return (
                  <div key={session.id} className="group flex shrink-0 items-center gap-0.5">
                    <Button
                      variant={isSelected ? 'secondary' : 'ghost'}
                      size="xs"
                      className="gap-1.5 px-2 font-normal"
                      onClick={() => setActiveId(session.id)}
                    >
                      <Terminal />
                      <span className="max-w-28 truncate">
                        {session.title}
                        {sessions.filter((s) => s.title === session.title).length > 1
                          ? ` ${index + 1}`
                          : ''}
                      </span>
                      {session.status === 'exited' ? (
                        <Badge variant="outline" className="h-4 px-1 text-[9px]">
                          fim
                        </Badge>
                      ) : null}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Fechar ${session.title}`}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      onClick={() => void killSession(session.id)}
                    >
                      <X />
                    </Button>
                  </div>
                )
              })}
            </div>
            <ScrollBar orientation="horizontal" />
          </ScrollArea>
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        {sessions.length === 0 ? (
          <Empty className="border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Terminal />
              </EmptyMedia>
              <EmptyTitle>Nenhum terminal aberto</EmptyTitle>
              <EmptyDescription>
                Abra um terminal no diretório deste projeto para executar comandos.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" disabled={creating} onClick={() => void createSession()}>
                {creating ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
                Novo terminal
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <div className="relative min-h-0 min-w-0 flex-1">
              {sessions.map((session) => (
                <TerminalCanvas
                  key={session.id}
                  session={session}
                  active={session.id === activeSession?.id}
                  visible={visible}
                  clearNonce={clearNonces[session.id] ?? 0}
                  terminalSettings={effectiveTerminalSettings}
                  onRestart={(item) => void restartSession(item)}
                />
              ))}
            </div>
            {!isSidebar ? (
              <aside
                aria-label="Sessões de terminal"
                className="flex w-44 shrink-0 flex-col border-l bg-card/20"
              >
                <ScrollArea className="min-h-0 flex-1 p-1.5">
                  <div className="flex flex-col gap-0.5">
                    {sessions.map((session, index) => {
                      const isSelected = session.id === activeSession?.id
                      return (
                        <div key={session.id} className="group flex items-center gap-0.5">
                          <Button
                            variant={isSelected ? 'secondary' : 'ghost'}
                            size="sm"
                            className="h-7 min-w-0 flex-1 justify-start gap-1.5 px-2 text-xs font-normal"
                            onClick={() => setActiveId(session.id)}
                          >
                            <Terminal />
                            <span className="truncate">
                              {session.title}
                              {sessions.filter((s) => s.title === session.title).length > 1
                                ? ` ${index + 1}`
                                : ''}
                            </span>
                            {session.status === 'exited' ? (
                              <Badge variant="outline" className="ml-auto h-4 px-1 text-[9px]">
                                fim
                              </Badge>
                            ) : null}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Fechar ${session.title}`}
                            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            onClick={() => void killSession(session.id)}
                          >
                            <X />
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </ScrollArea>
              </aside>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}
