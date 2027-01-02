import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowUp,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Monitor,
  Pencil,
  RefreshCw,
  Search,
  Terminal,
  X,
} from 'lucide-react'
import { cn } from 'cn'
import type { DirectoryEntry, DirectoryListing, DirectoryRoots, DirectoryShortcut } from '../../../shared/types'
import {
  buildWslUncPath,
  formatWslDisplayPath,
  isWslPath,
  parseWslHomeShortcutPath,
  parseWslPath,
} from '../../../shared/wsl'
import { Alert, AlertDescription } from './ui/alert'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from './ui/empty'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from './ui/input-group'
import { Label } from './ui/label'
import { ScrollArea } from './ui/scroll-area'
import { Separator } from './ui/separator'
import { Skeleton } from './ui/skeleton'
import { Spinner } from './ui/spinner'
import { Switch } from './ui/switch'

interface BreadcrumbSegment {
  label: string
  path: string
}

function buildBreadcrumbs(targetPath: string): BreadcrumbSegment[] {
  const wsl = parseWslPath(targetPath)
  if (wsl) {
    const segments: BreadcrumbSegment[] = [
      { label: wsl.distro, path: buildWslUncPath(wsl.distro, '/') },
    ]
    const parts = wsl.linuxPath.split('/').filter(Boolean)
    let acc = ''
    for (const part of parts) {
      acc += `/${part}`
      segments.push({ label: part, path: buildWslUncPath(wsl.distro, acc) })
    }
    return segments
  }

  const normalized = targetPath.replace(/\//g, '\\')
  const driveMatch = /^([A-Za-z]:\\?)(.*)$/.exec(normalized)
  if (driveMatch) {
    const driveRoot = driveMatch[1].endsWith('\\') ? driveMatch[1] : `${driveMatch[1]}\\`
    const rest = driveMatch[2].split('\\').filter(Boolean)
    const segments: BreadcrumbSegment[] = [{ label: driveRoot, path: driveRoot }]
    let current = driveRoot
    for (const part of rest) {
      current = current.endsWith('\\') ? `${current}${part}` : `${current}\\${part}`
      segments.push({ label: part, path: current })
    }
    return segments
  }

  return [{ label: targetPath, path: targetPath }]
}

function ShortcutIcon({ kind }: { kind: DirectoryShortcut['kind'] }) {
  switch (kind) {
    case 'home':
      return <Home data-icon="inline-start" />
    case 'desktop':
      return <Monitor data-icon="inline-start" />
    case 'documents':
      return <FileText data-icon="inline-start" />
    case 'drive':
      return <HardDrive data-icon="inline-start" />
    case 'wsl':
      return <Terminal data-icon="inline-start" />
  }
}

function cleanIpcError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  return message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '').trim()
}

export interface FolderPickerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (path: string) => Promise<void> | void
  onFallbackNative?: () => Promise<void> | void
}

export function FolderPickerDialog({
  open,
  onOpenChange,
  onSelect,
  onFallbackNative,
}: FolderPickerDialogProps) {
  const [roots, setRoots] = useState<DirectoryRoots | null>(null)
  const [listing, setListing] = useState<DirectoryListing | null>(null)
  const [selectedEntry, setSelectedEntry] = useState<DirectoryEntry | null>(null)
  const [loadingRoots, setLoadingRoots] = useState(false)
  const [loadingDir, setLoadingDir] = useState(false)
  const [loadingWslDistro, setLoadingWslDistro] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [editingPath, setEditingPath] = useState(false)
  const [pathDraft, setPathDraft] = useState('')

  const requestIdRef = useRef(0)
  const pathInputRef = useRef<HTMLInputElement | null>(null)

  const navigateTo = useCallback(
    async (targetPath: string, nextShowHidden = showHidden) => {
      const requestId = ++requestIdRef.current
      const shortcutDistro = parseWslHomeShortcutPath(targetPath)
      const parsedWsl = parseWslPath(targetPath)
      setLoadingDir(true)
      setLoadingWslDistro(shortcutDistro ?? parsedWsl?.distro ?? null)
      setError(null)
      setSelectedEntry(null)

      try {
        const result = await window.tera.call('listDirectories', {
          path: targetPath,
          showHidden: nextShowHidden,
        })
        if (requestId !== requestIdRef.current) return
        setListing(result)
        setPathDraft(result.path)
        setFilter('')
        setEditingPath(false)
      } catch (err) {
        if (requestId !== requestIdRef.current) return
        setError(cleanIpcError(err))
      } finally {
        if (requestId === requestIdRef.current) {
          setLoadingDir(false)
          setLoadingWslDistro(null)
        }
      }
    },
    [showHidden],
  )

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError(null)
    setSelectedEntry(null)
    setFilter('')
    setEditingPath(false)
    setLoadingRoots(true)

    void window.tera
      .call('directoryRoots', undefined)
      .then((result) => {
        if (cancelled) return
        setRoots(result)
        setLoadingRoots(false)
        if (result.defaultPath) {
          void navigateTo(result.defaultPath, showHidden)
        }
      })
      .catch((err) => {
        if (cancelled) return
        setLoadingRoots(false)
        setError(cleanIpcError(err))
      })

    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (editingPath) {
      pathInputRef.current?.focus()
      pathInputRef.current?.select()
    }
  }, [editingPath])

  const breadcrumbs = useMemo(
    () => (listing ? buildBreadcrumbs(listing.path) : []),
    [listing],
  )

  const filteredEntries = useMemo(() => {
    if (!listing) return []
    const needle = filter.trim().toLowerCase()
    if (!needle) return listing.entries
    return listing.entries.filter((entry) => entry.name.toLowerCase().includes(needle))
  }, [listing, filter])

  const targetPathToOpen = selectedEntry?.path ?? listing?.path ?? null
  const targetIsWsl = targetPathToOpen ? isWslPath(targetPathToOpen) : false
  const targetDisplay = targetPathToOpen ? formatWslDisplayPath(targetPathToOpen) : ''

  async function handleToggleHidden(checked: boolean) {
    setShowHidden(checked)
    if (listing) {
      await navigateTo(listing.path, checked)
    }
  }

  async function handleSubmitPath(event: React.FormEvent) {
    event.preventDefault()
    const raw = pathDraft.trim()
    if (!raw) return

    let nextPath = raw
    if (raw.startsWith('/') && listing?.wslDistro) {
      nextPath = buildWslUncPath(listing.wslDistro, raw)
    }
    await navigateTo(nextPath, showHidden)
  }

  async function handleConfirm() {
    if (!targetPathToOpen || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await onSelect(targetPathToOpen)
      onOpenChange(false)
    } catch (err) {
      setError(cleanIpcError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const isShortcutActive = (shortcut: DirectoryShortcut): boolean => {
    if (!listing) return false
    if (shortcut.kind === 'wsl' && shortcut.distro) {
      return listing.wslDistro?.toLowerCase() === shortcut.distro.toLowerCase()
    }
    return listing.path.toLowerCase() === shortcut.path.toLowerCase()
  }

  const needsRestart = Boolean(error && /opera[cç][aã]o desconhecida/i.test(error))

  async function handleFallbackNative() {
    if (!onFallbackNative || submitting) return
    setSubmitting(true)
    try {
      await onFallbackNative()
      onOpenChange(false)
    } catch (err) {
      setError(cleanIpcError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[560px] max-h-[85vh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="px-4 pt-4 pb-3">
          <DialogTitle>Abrir projeto</DialogTitle>
          <DialogDescription>
            {roots && roots.wsl.length > 0
              ? 'Navegue pelas pastas do Windows ou das distribuições WSL instaladas.'
              : 'Selecione uma pasta local para abrir como projeto no Tera.'}
          </DialogDescription>
        </DialogHeader>

        <Separator />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="flex w-52 shrink-0 flex-col border-r bg-muted/20">
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-4 p-3">
                <div className="flex flex-col gap-1">
                  <span className="px-2 text-xs font-medium text-muted-foreground">Windows</span>
                  {loadingRoots && !roots ? (
                    <div className="flex flex-col gap-1.5 px-2 py-1">
                      <Skeleton className="h-7 w-full" />
                      <Skeleton className="h-7 w-full" />
                      <Skeleton className="h-7 w-4/5" />
                    </div>
                  ) : (
                    roots?.windows.map((shortcut) => (
                      <Button
                        key={shortcut.id}
                        variant={isShortcutActive(shortcut) ? 'secondary' : 'ghost'}
                        size="sm"
                        className="w-full justify-start"
                        onClick={() => void navigateTo(shortcut.path)}
                      >
                        <ShortcutIcon kind={shortcut.kind} />
                        <span className="truncate">{shortcut.label}</span>
                      </Button>
                    ))
                  )}
                </div>

                {roots && roots.wsl.length > 0 ? (
                  <>
                    <Separator />
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between px-2">
                        <span className="text-xs font-medium text-muted-foreground">WSL</span>
                        <Badge variant="outline">Linux</Badge>
                      </div>
                      {roots.wsl.map((shortcut) => (
                        <Button
                          key={shortcut.id}
                          variant={isShortcutActive(shortcut) ? 'secondary' : 'ghost'}
                          size="sm"
                          className="w-full justify-start"
                          onClick={() => void navigateTo(shortcut.path)}
                        >
                          <ShortcutIcon kind="wsl" />
                          <span className="min-w-0 flex-1 truncate text-left">
                            {shortcut.label}
                          </span>
                          {shortcut.isDefault ? (
                            <Badge variant="secondary">Padrão</Badge>
                          ) : null}
                        </Button>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            </ScrollArea>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-1.5 border-b px-3 py-2">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Pasta anterior"
                disabled={!listing?.parentPath || loadingDir}
                onClick={() => {
                  if (listing?.parentPath) void navigateTo(listing.parentPath)
                }}
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Atualizar lista"
                disabled={!listing || loadingDir}
                onClick={() => {
                  if (listing) void navigateTo(listing.path)
                }}
              >
                <RefreshCw />
              </Button>

              {editingPath ? (
                <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(e) => void handleSubmitPath(e)}>
                  <InputGroup className="flex-1">
                    <InputGroupInput
                      ref={pathInputRef}
                      value={pathDraft}
                      onChange={(e) => setPathDraft(e.target.value)}
                      placeholder="Digite ou cole um caminho (ex.: C:\projetos ou \\wsl.localhost\Ubuntu\home)"
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingPath(false)
                          setPathDraft(listing?.path ?? '')
                        }
                      }}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        size="icon-xs"
                        aria-label="Cancelar edição de caminho"
                        onClick={() => {
                          setEditingPath(false)
                          setPathDraft(listing?.path ?? '')
                        }}
                      >
                        <X />
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                  <Button type="submit" size="sm" variant="secondary" disabled={loadingDir}>
                    Ir
                  </Button>
                </form>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-lg border bg-muted/30 px-2 py-1">
                  {listing?.wslDistro ? <Badge variant="secondary">WSL</Badge> : null}
                  <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
                    {breadcrumbs.map((segment, index) => (
                      <div key={segment.path} className="flex shrink-0 items-center gap-0.5">
                        {index > 0 ? (
                          <ChevronRight className="size-3.5 text-muted-foreground" />
                        ) : null}
                        <Button
                          variant="ghost"
                          size="xs"
                          className="max-w-44"
                          onClick={() => void navigateTo(segment.path)}
                        >
                          <span className="truncate">{segment.label}</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Editar caminho"
                    onClick={() => {
                      setPathDraft(listing?.path ?? '')
                      setEditingPath(true)
                    }}
                  >
                    <Pencil />
                  </Button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 border-b px-3 py-2">
              <InputGroup className="flex-1">
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filtrar pastas neste diretório..."
                  aria-label="Filtrar pastas"
                />
                {filter ? (
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      size="icon-xs"
                      aria-label="Limpar filtro"
                      onClick={() => setFilter('')}
                    >
                      <X />
                    </InputGroupButton>
                  </InputGroupAddon>
                ) : null}
              </InputGroup>

              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  id="folder-picker-hidden"
                  size="sm"
                  checked={showHidden}
                  onCheckedChange={(checked) => void handleToggleHidden(checked)}
                />
                <Label htmlFor="folder-picker-hidden" className="text-xs text-muted-foreground">
                  Pastas ocultas
                </Label>
              </div>
            </div>

            {error ? (
              <div className="px-3 pt-3">
                <Alert variant="destructive">
                  <AlertCircle />
                  <AlertDescription className="flex flex-col gap-2">
                    <span>
                      {needsRestart
                        ? 'O processo principal do Tera precisa ser reiniciado para ativar o novo navegador de pastas e WSL.'
                        : error}
                    </span>
                    {needsRestart && onFallbackNative ? (
                      <div>
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={submitting}
                          onClick={() => void handleFallbackNative()}
                        >
                          Usar seletor nativo do Windows
                        </Button>
                      </div>
                    ) : null}
                  </AlertDescription>
                </Alert>
              </div>
            ) : null}

            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-0.5 p-2">
                {loadingDir ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-14 text-muted-foreground">
                    <Spinner className="size-5" />
                    <span className="text-sm">
                      {loadingWslDistro
                        ? `Acessando distribuição WSL (${loadingWslDistro})...`
                        : 'Carregando pastas...'}
                    </span>
                  </div>
                ) : !listing && error ? null : filteredEntries.length === 0 ? (
                  <Empty className="py-12">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <FolderOpen />
                      </EmptyMedia>
                      <EmptyTitle>
                        {filter ? 'Nenhuma pasta corresponde ao filtro' : 'Nenhuma subpasta aqui'}
                      </EmptyTitle>
                      <EmptyDescription>
                        {filter
                          ? 'Limpe o filtro ou navegue para outro diretório.'
                          : 'Você pode abrir esta pasta diretamente clicando em "Abrir pasta atual".'}
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  filteredEntries.map((entry) => {
                    const isSelected = selectedEntry?.path === entry.path
                    return (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={() => setSelectedEntry(isSelected ? null : entry)}
                        onDoubleClick={() => void navigateTo(entry.path)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void navigateTo(entry.path)
                          }
                        }}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          isSelected
                            ? 'bg-accent text-accent-foreground'
                            : 'hover:bg-muted/60',
                          entry.hidden && 'text-muted-foreground',
                        )}
                      >
                        <Folder className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                        {entry.hidden ? <Badge variant="outline">Oculta</Badge> : null}
                      </button>
                    )
                  })
                )}
              </div>
            </ScrollArea>
          </div>
        </div>

        <Separator />

        <DialogFooter className="flex-row items-center justify-between gap-3 px-4 py-3 sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {targetIsWsl ? <Badge variant="secondary">WSL</Badge> : null}
            <span
              className="truncate text-xs text-muted-foreground"
              title={targetPathToOpen ?? undefined}
            >
              {targetDisplay || 'Nenhuma pasta selecionada'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button
              onClick={() => void handleConfirm()}
              disabled={!targetPathToOpen || loadingDir || submitting}
            >
              {submitting ? <Spinner data-icon="inline-start" /> : <FolderOpen data-icon="inline-start" />}
              {selectedEntry ? `Abrir "${selectedEntry.name}"` : 'Abrir pasta atual'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
