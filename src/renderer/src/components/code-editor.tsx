import { useCallback, useEffect, useRef, useState } from 'react'
import Editor, { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import {
  File,
  Folder,
  ChevronRight,
  ChevronDown,
  Save,
  X,
  FilePlus,
  FolderPlus,
  Pencil,
  Trash2,
  Search,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { Blank, reportError } from './common'
import { DEFAULT_EDITOR_SETTINGS } from '../../../shared/settings'
import type { Context, EditorSettings, FileDocument, FileEntry } from '../../../shared/types'

self.MonacoEnvironment = {
  getWorker: (_id, label) => {
    if (label === 'typescript' || label === 'javascript') return new TsWorker()
    if (label === 'json') return new JsonWorker()
    if (['css', 'scss', 'less'].includes(label)) return new CssWorker()
    if (['html', 'handlebars', 'razor'].includes(label)) return new HtmlWorker()
    return new EditorWorker()
  },
}
loader.config({ monaco })
const TERABYTE_THEME = 'terabyte-dark'
function defineTerabyteTheme(instance: typeof monaco) {
  instance.editor.defineTheme(TERABYTE_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#0a0a0a',
      'editorGutter.background': '#0a0a0a',
      'editor.foreground': '#fafafa',
      'editor.lineHighlightBackground': '#171717',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': '#525252',
      'editorLineNumber.activeForeground': '#d4d4d4',
      'editor.selectionBackground': '#262626',
      'editor.inactiveSelectionBackground': '#1c1c1c',
      'editorCursor.foreground': '#fafafa',
      'editorIndentGuide.background1': '#262626',
      'editorIndentGuide.activeBackground1': '#404040',
      'editorWidget.background': '#171717',
      'editorWidget.border': '#262626',
      'editorHoverWidget.background': '#171717',
      'editorHoverWidget.border': '#262626',
      'editorSuggestWidget.background': '#171717',
      'editorSuggestWidget.border': '#262626',
      'editorSuggestWidget.selectedBackground': '#262626',
      'scrollbarSlider.background': '#ffffff14',
      'scrollbarSlider.hoverBackground': '#ffffff24',
      'scrollbarSlider.activeBackground': '#ffffff33',
      focusBorder: '#525252',
    },
  })
}
interface OpenDocument extends FileDocument {
  key: string
  context: Context
  draft: string
  external: boolean
}
function contextKey(context: Context) {
  return `${context.projectId}/${context.runId ?? 'project'}`
}
function language(path: string) {
  const extension = path.split('.').pop()?.toLowerCase() ?? ''
  return (
    (
      {
        ts: 'typescript',
        tsx: 'typescript',
        js: 'javascript',
        jsx: 'javascript',
        json: 'json',
        css: 'css',
        html: 'html',
        md: 'markdown',
        py: 'python',
        rs: 'rust',
        go: 'go',
        yml: 'yaml',
        yaml: 'yaml',
        sh: 'shell',
        ps1: 'powershell',
        sql: 'sql',
      } as Record<string, string>
    )[extension] ?? 'plaintext'
  )
}
function Tree({
  context,
  path,
  version,
  open,
  choose,
  selected,
}: {
  context: Context
  path: string
  version: number
  open: (path: string) => void
  choose: (entry: FileEntry) => void
  selected?: string
}) {
  const [entries, setEntries] = useState<FileEntry[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const key = contextKey(context)
  useEffect(() => {
    let alive = true
    void window.tera
      .call('listFiles', { ...context, path })
      .then((result) => {
        if (alive) setEntries(result)
      })
      .catch(reportError)
    return () => {
      alive = false
    }
  }, [key, path, version]) // context is represented by its stable key
  return (
    <div className="flex flex-col">
      {entries.map((entry) => (
        <div key={entry.path}>
          <Button
            variant={selected === entry.path ? 'secondary' : 'ghost'}
            className="h-8 w-full justify-start gap-1 px-2 text-xs"
            onClick={() => {
              choose(entry)
              if (entry.directory)
                setExpanded((current) => {
                  const next = new Set(current)
                  if (next.has(entry.path)) next.delete(entry.path)
                  else next.add(entry.path)
                  return next
                })
              else open(entry.path)
            }}
          >
            {entry.directory ? (
              expanded.has(entry.path) ? (
                <ChevronDown />
              ) : (
                <ChevronRight />
              )
            ) : (
              <File />
            )}
            {entry.directory && <Folder />}
            <span className="truncate">{entry.name}</span>
          </Button>
          {entry.directory && expanded.has(entry.path) && (
            <div className="ml-3">
              <Tree
                context={context}
                path={entry.path}
                version={version}
                open={open}
                choose={choose}
                selected={selected}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
export default function CodeEditor({
  context,
  label,
  visible,
  onDirty,
  requestedFile,
  requestedFileSeq = 0,
  hideExplorer = false,
  onOpenInNewTab,
  editorSettings,
}: {
  context: Context
  label: string
  visible: boolean
  onDirty: (dirty: boolean) => void
  requestedFile?: string
  requestedFileSeq?: number
  hideExplorer?: boolean
  onOpenInNewTab?: (path?: string) => void
  editorSettings?: EditorSettings
}) {
  const editorPrefs = editorSettings ?? DEFAULT_EDITOR_SETTINGS
  const editorPrefsRef = useRef(editorPrefs)
  editorPrefsRef.current = editorPrefs
  const [documents, setDocuments] = useState<OpenDocument[]>([])
  const documentsRef = useRef(documents)
  documentsRef.current = documents
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const [active, setActive] = useState('')
  const activeRef = useRef(active)
  activeRef.current = active
  const updateDraft = useCallback(
    (value: string | undefined) =>
      setDocuments((all) =>
        all.map((d) => (d.key === activeRef.current ? { ...d, draft: value ?? '' } : d)),
      ),
    [],
  )
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState<FileEntry>()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FileEntry[]>([])
  const [action, setAction] = useState<'file' | 'folder' | 'rename' | null>(null)
  const [pathInput, setPathInput] = useState('')
  const [closing, setClosing] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState(false)
  const key = contextKey(context)
  const contextDocs = documents.filter((d) => contextKey(d.context) === key)
  const document = contextDocs.find((d) => d.key === active)
  const isDirty = Boolean(document && document.draft !== document.text)
  useEffect(() => {
    if (
      document &&
      document.draft === document.text &&
      editorRef.current &&
      editorRef.current.getModel()?.uri.toString() === monaco.Uri.parse(document.key).toString() &&
      editorRef.current.getValue() !== document.text
    )
      editorRef.current.setValue(document.text)
  }, [document?.key, document?.revision])
  useEffect(() => {
    setSelected(undefined)
    setQuery('')
    setActive('')
  }, [key])
  useEffect(() => {
    onDirty(documents.some((d) => d.draft !== d.text))
  }, [documents, onDirty])
  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => {
      if (query.trim())
        void window.tera
          .call('searchFiles', { ...context, query })
          .then((value) => {
            if (alive) setResults(value)
          })
          .catch(reportError)
      else setResults([])
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [key, query, version])
  useEffect(
    () =>
      window.tera.onChange((event) => {
        if (event.type !== 'files') return
        setVersion((v) => v + 1)
        for (const doc of documentsRef.current) {
          void window.tera
            .call('readFile', { ...doc.context, path: doc.path })
            .then((current) => {
              setDocuments((all) =>
                all.map((d) =>
                  d.key !== doc.key || current.revision === d.revision
                    ? d
                    : d.draft !== d.text
                      ? { ...d, external: true }
                      : { ...d, ...current, draft: current.text, external: false },
                ),
              )
            })
            .catch(() =>
              setDocuments((all) =>
                all.map((d) => (d.key === doc.key ? { ...d, external: true } : d)),
              ),
            )
        }
      }),
    [],
  )
  async function open(path: string) {
    const fileKey = `${key}/${path}`
    if (documentsRef.current.some((d) => d.key === fileKey)) {
      try {
        const current = await window.tera.call('readFile', { ...context, path })
        setDocuments((all) =>
          all.map((d) =>
            d.key !== fileKey || d.revision === current.revision
              ? d
              : d.draft !== d.text
                ? { ...d, external: true }
                : { ...d, ...current, draft: current.text, external: false },
          ),
        )
      } catch {
        setDocuments((all) => all.map((d) => (d.key === fileKey ? { ...d, external: true } : d)))
      }
      setActive(fileKey)
      return
    }
    try {
      const doc = await window.tera.call('readFile', { ...context, path })
      setDocuments((all) =>
        all.some((d) => d.key === fileKey)
          ? all
          : [
              ...all,
              { ...doc, key: fileKey, context: { ...context }, draft: doc.text, external: false },
            ],
      )
      setActive(fileKey)
    } catch (error) {
      reportError(error)
    }
  }
  useEffect(() => {
    if (requestedFile) void open(requestedFile)
  }, [key, requestedFile, requestedFileSeq])
  async function save() {
    if (!document || document.binary || saving) return
    setSaving(true)
    const submitted = document.draft
    try {
      const result = await window.tera.call('saveFile', {
        ...document.context,
        path: document.path,
        text: submitted,
        revision: document.revision,
      })
      setDocuments((all) =>
        all.map((d) =>
          d.key === document.key ? { ...d, ...result, draft: d.draft, external: false } : d,
        ),
      )
    } catch (error) {
      reportError(error)
    } finally {
      setSaving(false)
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (visible && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveRef.current()
      }
    }
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [visible])
  useEffect(() => {
    if (
      editorPrefs.autoSave !== 'afterDelay' ||
      !document ||
      document.binary ||
      document.external ||
      !isDirty ||
      saving
    ) {
      return
    }
    const timer = setTimeout(() => {
      void saveRef.current()
    }, editorPrefs.autoSaveDelayMs)
    return () => clearTimeout(timer)
  }, [
    editorPrefs.autoSave,
    editorPrefs.autoSaveDelayMs,
    document?.key,
    document?.draft,
    document?.binary,
    document?.external,
    isDirty,
    saving,
  ])
  function startAction(type: 'file' | 'folder' | 'rename') {
    setAction(type)
    setPathInput(
      type === 'rename' ? (selected?.path ?? '') : selected?.directory ? selected.path + '/' : '',
    )
  }
  async function performAction() {
    try {
      if (action === 'rename' && selected)
        await window.tera.call('renameFile', { ...context, path: selected.path, target: pathInput })
      else
        await window.tera.call('createFile', {
          ...context,
          path: pathInput,
          directory: action === 'folder',
        })
      setAction(null)
      setVersion((v) => v + 1)
    } catch (error) {
      reportError(error)
    }
  }
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  function copyContent() {
    if (!document || document.binary) return
    void navigator.clipboard
      .writeText(document.draft)
      .then(() => setCopied(true))
      .catch(() => {})
  }
  async function reload() {
    if (!document) return
    try {
      const current = await window.tera.call('readFile', {
        ...document.context,
        path: document.path,
      })
      setDocuments((all) =>
        all.map((d) =>
          d.key === document.key ? { ...d, ...current, draft: current.text, external: false } : d,
        ),
      )
    } catch (error) {
      reportError(error)
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ResizablePanelGroup orientation="horizontal">
        {!hideExplorer && (
          <ResizablePanel defaultSize="24%" minSize="170px">
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between gap-2 p-3">
                <span className="truncate text-xs font-semibold">EXPLORADOR</span>
                <div className="flex">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Novo arquivo"
                    onClick={() => startAction('file')}
                  >
                    <FilePlus />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Nova pasta"
                    onClick={() => startAction('folder')}
                  >
                    <FolderPlus />
                  </Button>
                </div>
              </div>
              <div className="px-3 pb-3">
                <Input
                  aria-label="Buscar arquivos"
                  placeholder="Buscar arquivo…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <ScrollArea className="min-h-0 flex-1 px-1">
                {query ? (
                  results.map((entry) => (
                    <Button
                      key={entry.path}
                      variant="ghost"
                      className="h-auto w-full justify-start text-xs"
                      onClick={() => void open(entry.path)}
                    >
                      <Search data-icon="inline-start" />
                      <span className="truncate">{entry.path}</span>
                    </Button>
                  ))
                ) : (
                  <Tree
                    key={key}
                    context={context}
                    path=""
                    version={version}
                    open={(path) => void open(path)}
                    choose={setSelected}
                    selected={selected?.path}
                  />
                )}
              </ScrollArea>
              {selected && (
                <div className="flex items-center justify-between p-2">
                  <span className="truncate text-xs text-muted-foreground">{selected.name}</span>
                  <div className="flex">
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Renomear seleção"
                      onClick={() => startAction('rename')}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Excluir seleção"
                      onClick={() =>
                        void window.tera
                          .call('trashFile', { ...context, path: selected.path })
                          .catch(reportError)
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </ResizablePanel>
        )}
        {!hideExplorer && <ResizableHandle />}
        <ResizablePanel minSize="250px">
          <div className="flex h-full min-h-0 flex-col bg-background">
            {contextDocs.length > 0 && (
              <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b bg-muted/20 px-2">
                <Tabs
                  value={active}
                  onValueChange={setActive}
                  className="min-w-0 overflow-x-auto overflow-y-hidden"
                >
                  <TabsList variant="line" className="h-8">
                    {contextDocs.map((d) => (
                      <TabsTrigger key={d.key} value={d.key} className="max-w-48 gap-1.5 px-2 text-xs">
                        <File className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">
                          {d.path.split(/[\\/]/).pop()}
                          {d.draft !== d.text ? ' •' : ''}
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label={`Fechar ${d.path}`}
                          className="rounded-sm p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (d.draft !== d.text) setClosing(d.key)
                            else setDocuments((all) => all.filter((doc) => doc.key !== d.key))
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.stopPropagation()
                              setClosing(d.key)
                            }
                          }}
                        >
                          <X className="size-3" />
                        </span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                <div className="flex shrink-0 items-center gap-1">
                  {onOpenInNewTab && document ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label="Abrir em nova aba"
                          onClick={() => onOpenInNewTab(document.path)}
                        >
                          <ExternalLink />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">Abrir em nova aba</TooltipContent>
                    </Tooltip>
                  ) : null}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={copied ? 'Código copiado' : 'Copiar código'}
                        disabled={!document || document.binary}
                        onClick={copyContent}
                      >
                        {copied ? <Check /> : <Copy />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {copied ? 'Copiado' : 'Copiar código'}
                    </TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-xs"
                        variant={isDirty ? 'secondary' : 'ghost'}
                        aria-label="Salvar arquivo"
                        disabled={!document || document.binary || saving || !isDirty}
                        onClick={() => void save()}
                      >
                        <Save />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">Salvar (Ctrl+S)</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            )}
            {document?.external && (
              <Alert className="m-3 w-auto">
                <AlertTitle>O arquivo mudou fora do editor</AlertTitle>
                <AlertDescription className="flex flex-col items-start gap-2">
                  <span>
                    Suas edições foram preservadas. Copie-as antes de recarregar; o salvamento não
                    sobrescreverá uma revisão diferente.
                  </span>
                  <Button variant="outline" size="sm" onClick={() => void reload()}>
                    Descartar minhas edições e recarregar
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            <div className="min-h-0 flex-1">
              {document ? (
                document.binary ? (
                  <Blank
                    title="Arquivo binário"
                    description="Este arquivo não pode ser editado como texto UTF-8."
                  />
                ) : (
                  <Editor
                    path={document.key}
                    defaultValue={document.draft}
                    beforeMount={defineTerabyteTheme}
                    onMount={(editor) => {
                      editorRef.current = editor
                      editor.onDidBlurEditorWidget(() => {
                        if (editorPrefsRef.current.autoSave !== 'onFocusChange') return
                        const current = documentsRef.current.find(
                          (item) => item.key === activeRef.current,
                        )
                        if (
                          current &&
                          !current.binary &&
                          !current.external &&
                          current.draft !== current.text
                        ) {
                          void saveRef.current()
                        }
                      })
                    }}
                    language={language(document.path)}
                    theme={TERABYTE_THEME}
                    onChange={updateDraft}
                    options={{
                      fontSize: editorPrefs.fontSize,
                      lineHeight: editorPrefs.lineHeight,
                      fontFamily: editorPrefs.fontFamily,
                      fontLigatures: editorPrefs.fontLigatures,
                      tabSize: editorPrefs.tabSize,
                      insertSpaces: editorPrefs.insertSpaces,
                      minimap: { enabled: editorPrefs.minimap },
                      lineNumbers: editorPrefs.lineNumbers,
                      padding: { top: 12, bottom: 12 },
                      renderLineHighlight: editorPrefs.renderLineHighlight,
                      overviewRulerBorder: false,
                      hideCursorInOverviewRuler: true,
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      wordWrap: editorPrefs.wordWrap,
                      scrollbar: {
                        verticalScrollbarSize: 8,
                        horizontalScrollbarSize: 8,
                      },
                    }}
                  />
                )
              ) : (
                <Blank
                  title="Seu código, no contexto certo"
                  description={
                    hideExplorer
                      ? 'Selecione um arquivo no explorador ao lado para visualizar ou editar aqui.'
                      : 'Selecione um arquivo no explorador para começar a editar.'
                  }
                >
                  {onOpenInNewTab ? (
                    <Button variant="outline" size="sm" onClick={() => onOpenInNewTab()}>
                      <ExternalLink data-icon="inline-start" />
                      Abrir editor em nova aba
                    </Button>
                  ) : null}
                </Blank>
              )}
            </div>
            <div className="flex h-7 shrink-0 items-center justify-between gap-2 border-t bg-muted/20 px-3 text-xs text-muted-foreground">
              <span className="truncate font-mono text-[11px]">{document?.path || label}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                {document && !document.binary && (
                  <Badge variant="secondary" className="h-4 px-1.5 font-mono text-[10px]">
                    {language(document.path)}
                  </Badge>
                )}
                <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                  {isDirty ? 'Alterado' : 'Projeto'}
                </Badge>
              </div>
            </div>
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
      <Dialog open={!!action} onOpenChange={(open) => !open && setAction(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {action === 'rename'
                ? 'Renomear'
                : action === 'folder'
                  ? 'Nova pasta'
                  : 'Novo arquivo'}
            </DialogTitle>
            <DialogDescription>Caminho relativo à raiz de {label}.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void performAction()
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="file-path">Caminho</FieldLabel>
                <Input
                  id="file-path"
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  autoFocus
                  required
                />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setAction(null)}>
                Cancelar
              </Button>
              <Button type="submit">Confirmar</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!closing} onOpenChange={(open) => !open && setClosing(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Descartar edições não salvas?</DialogTitle>
            <DialogDescription>
              Fechar esta aba descartará as alterações feitas no editor.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClosing(undefined)}>
              Continuar editando
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setDocuments((all) => all.filter((d) => d.key !== closing))
                setClosing(undefined)
              }}
            >
              Descartar e fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
