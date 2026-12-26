import { useCallback, useEffect, useRef, useState } from 'react'
import {
  GitFork,
  GitBranch,
  GitPullRequest,
  RefreshCw,
  Upload,
  Download,
  ExternalLink,
} from 'lucide-react'
import { toast } from 'sonner'
import type { GitHubState, Project, RepositoryAction, RepositoryState } from '../../../shared/types'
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Field, FieldGroup, FieldLabel, FieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Separator } from '@/components/ui/separator'
import { Blank, Choice, reportError } from './common'

export function GitHub({ project, active }: { project: Project; active: boolean }) {
  const [repo, setRepo] = useState<RepositoryState>()
  const [github, setGithub] = useState<GitHubState>()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [branch, setBranch] = useState('')
  const [message, setMessage] = useState('')
  const [filter, setFilter] = useState('OPEN')
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [base, setBase] = useState('')
  const request = useRef(0)
  const working = useRef(false)
  const refresh = useCallback(async () => {
    const id = ++request.current
    setLoading(true)
    const [local, remote] = await Promise.allSettled([
      window.tera.call('repositoryState', { projectId: project.id }),
      window.tera.call('githubState', { projectId: project.id }),
    ])
    if (id !== request.current) return
    if (local.status === 'fulfilled') {
      setRepo(local.value)
      setError('')
    } else {
      setRepo(undefined)
      setError(
        'Não foi possível ler o Git. Abra a raiz de um repositório inicializado e verifique se o Git está instalado.',
      )
    }
    if (remote.status === 'fulfilled') setGithub(remote.value)
    else
      setGithub({
        available: false,
        pulls: [],
        error: 'Não foi possível consultar o GitHub. Tente atualizar.',
      })
    setLoading(false)
  }, [project.id])
  useEffect(() => {
    void refresh()
    return () => {
      request.current++
    }
  }, [refresh])
  async function mutate(action: RepositoryAction) {
    if (!repo || working.current) return
    working.current = true
    setBusy(true)
    try {
      const completed = await window.tera.call('repositoryMutate', {
        projectId: project.id,
        revision: repo.revision,
        action,
      })
      if (completed) {
        toast.success('Operação Git concluída.')
        if (action.kind === 'commit') setMessage('')
        if (action.kind === 'createBranch') setBranch('')
      }
    } catch (error) {
      reportError(error)
    } finally {
      await refresh()
      working.current = false
      setBusy(false)
    }
  }
  async function createPull() {
    if (!repo?.repository || working.current) return
    working.current = true
    setBusy(true)
    try {
      const number = await window.tera.call('githubCreatePull', {
        projectId: project.id,
        revision: repo.revision,
        repository: repo.repository,
        base,
        title,
        body,
      })
      if (number) {
        toast.success(`Pull request #${number} criado em rascunho.`)
        setCreating(false)
        setTitle('')
        setBody('')
      }
    } catch (error) {
      reportError(error)
    } finally {
      await refresh()
      working.current = false
      setBusy(false)
    }
  }
  const disabled = busy || loading || active || !repo
  const pulls = github?.pulls.filter((pull) => filter === 'all' || pull.state === filter) ?? []
  const staged = repo?.files.filter((file) => ![' ', '?'].includes(file.index)) ?? []
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <GitFork /> GitHub
          </h1>
          <p className="text-sm text-muted-foreground">
            {repo?.repository ?? project.name} · Código, colaboração e histórico.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {repo?.branch && (
            <Badge variant="outline">
              <GitBranch data-icon="inline-start" />
              {repo.branch}
            </Badge>
          )}
          {github?.login && <Badge variant="secondary">@{github.login}</Badge>}
          <Button variant="outline" disabled={busy || loading} onClick={() => void refresh()}>
            <RefreshCw data-icon="inline-start" />
            {loading ? 'Atualizando…' : 'Atualizar'}
          </Button>
          <Button
            variant="outline"
            disabled={!repo?.repository}
            onClick={() =>
              void window.tera.call('githubOpen', { projectId: project.id }).catch(reportError)
            }
          >
            <ExternalLink data-icon="inline-start" />
            Abrir no GitHub
          </Button>
        </div>
      </div>
      {active && (
        <Alert>
          <AlertTitle>IA em execução</AlertTitle>
          <AlertDescription>
            Encerre as execuções deste projeto para fazer alterações no Git.
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Repositório indisponível</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {github?.error && (
        <Alert>
          <AlertTitle>{github.login ? 'GitHub indisponível' : 'Conectar ao GitHub'}</AlertTitle>
          <AlertDescription>
            {github.error}
            <p>
              A sessão é gerenciada pelo GitHub CLI. O Tera não armazena seu token. As operações
              Git locais continuam disponíveis.
            </p>
          </AlertDescription>
        </Alert>
      )}
      {loading && !repo ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <Tabs defaultValue="pulls" className="gap-5">
          <TabsList>
            <TabsTrigger value="pulls">Pull requests</TabsTrigger>
            <TabsTrigger value="changes">
              Alterações {repo ? `(${repo.files.length})` : ''}
            </TabsTrigger>
            <TabsTrigger value="branches">Branches</TabsTrigger>
          </TabsList>
          <TabsContent value="pulls">
            <Card>
              <CardHeader>
                <CardTitle>Pull requests</CardTitle>
                <CardDescription>
                  Até 100 PRs recentes do repositório. Atualize para consultar mudanças no GitHub.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="w-48">
                    <Choice
                      label="Filtrar pull requests"
                      value={filter}
                      onChange={setFilter}
                      options={[
                        { value: 'OPEN', label: 'Abertos' },
                        { value: 'CLOSED', label: 'Fechados' },
                        { value: 'MERGED', label: 'Integrados' },
                        { value: 'all', label: 'Todos' },
                      ]}
                    />
                  </div>
                  <Button
                    disabled={
                      disabled || !github?.login || !!github.error || !repo?.branch || !repo.head
                    }
                    onClick={() => {
                      setBase(github?.defaultBranch ?? 'main')
                      setCreating(true)
                    }}
                  >
                    <GitPullRequest data-icon="inline-start" />
                    Novo pull request
                  </Button>
                </div>
                {!pulls.length ? (
                  <Blank
                    title={github?.error ? 'Conecte o repositório' : 'Nenhum pull request'}
                    description={
                      github?.error
                        ? 'Os PRs aparecerão após conectar sua conta e configurar o origin.'
                        : 'Nenhum resultado neste filtro entre os PRs carregados.'
                    }
                  />
                ) : (
                  pulls.map((pull) => (
                    <div key={pull.number} className="flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex min-w-0 flex-col gap-1">
                          <p className="truncate font-medium">{pull.title}</p>
                          <p className="text-sm text-muted-foreground">
                            #{pull.number} · {pull.author?.login ?? 'Conta removida'} ·{' '}
                            {pull.headRefName} → {pull.baseRefName}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge variant="outline">
                            {pull.isDraft
                              ? 'Rascunho'
                              : pull.state === 'OPEN'
                                ? 'Aberto'
                                : pull.state === 'MERGED'
                                  ? 'Integrado'
                                  : 'Fechado'}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Abrir PR #${pull.number}`}
                            onClick={() =>
                              void window.tera
                                .call('githubOpen', { projectId: project.id, number: pull.number })
                                .catch(reportError)
                            }
                          >
                            <ExternalLink />
                          </Button>
                        </div>
                      </div>
                      <Separator />
                    </div>
                  ))
                )}
              </CardContent>
              <CardFooter>
                <p className="text-sm text-muted-foreground">
                  Revisões, comentários e merge estão disponíveis ao abrir o PR no GitHub.
                </p>
              </CardFooter>
            </Card>
          </TabsContent>
          <TabsContent value="changes" className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Alterações locais</CardTitle>
                <CardDescription>
                  Prepare os arquivos que deseja incluir. O commit usa somente o conteúdo preparado.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {!repo?.files.length ? (
                  <Blank
                    title="Nenhuma alteração"
                    description="Suas alterações aparecerão aqui depois de salvar os arquivos."
                  />
                ) : (
                  repo.files.map((file) => (
                    <div key={file.path} className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <Badge variant="outline">
                          {file.index}
                          {file.working}
                        </Badge>
                        <span className="truncate text-sm" title={file.path}>
                          {file.path}
                        </span>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        {![' ', '?'].includes(file.index) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={() => void mutate({ kind: 'unstage', path: file.path })}
                          >
                            Retirar do commit
                          </Button>
                        )}
                        {file.working !== ' ' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled}
                            onClick={() => void mutate({ kind: 'stage', path: file.path })}
                          >
                            Preparar
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Revisar e fazer commit</CardTitle>
                <CardDescription>
                  {staged.length} arquivo(s) preparado(s). Fazer commit não envia alterações ao
                  GitHub.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {repo?.stagedDiff && (
                  <pre
                    aria-label="Diff preparado para commit"
                    className="max-h-80 overflow-auto rounded-md border bg-muted p-4 text-xs"
                  >
                    {repo.stagedDiff}
                  </pre>
                )}
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="commit-message">Mensagem do commit</FieldLabel>
                    <Textarea
                      id="commit-message"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      maxLength={10000}
                      placeholder="Descreva o que mudou"
                      disabled={busy}
                    />
                  </Field>
                </FieldGroup>
              </CardContent>
              <CardFooter>
                <Button
                  disabled={disabled || !staged.length || !message.trim()}
                  onClick={() => void mutate({ kind: 'commit', message })}
                >
                  Revisar commit
                </Button>
              </CardFooter>
            </Card>
          </TabsContent>
          <TabsContent value="branches" className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Branches locais</CardTitle>
                <CardDescription>
                  Crie uma branch a partir da atual ou troque de contexto com os arquivos salvos e
                  sem alterações pendentes.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {!repo?.branch && (
                  <Alert>
                    <AlertTitle>Sem branch selecionada</AlertTitle>
                    <AlertDescription>
                      O HEAD está destacado ou o repositório está indisponível.
                    </AlertDescription>
                  </Alert>
                )}
                {repo?.branches.map((name) => (
                  <div className="flex items-center justify-between gap-3" key={name}>
                    <span className="truncate text-sm">{name}</span>
                    <div className="flex gap-2">
                      {name === repo.branch ? (
                        <Badge>Atual</Badge>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={disabled}
                            onClick={() => void mutate({ kind: 'switchBranch', branch: name })}
                          >
                            Selecionar
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={() => void mutate({ kind: 'deleteBranch', branch: name })}
                          >
                            Excluir
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                <Separator />
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="new-branch">Nova branch</FieldLabel>
                    <Input
                      id="new-branch"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="feature/minha-alteracao"
                      maxLength={200}
                      disabled={busy}
                    />
                    <FieldDescription>
                      A nova branch será selecionada após a criação.
                    </FieldDescription>
                  </Field>
                </FieldGroup>
              </CardContent>
              <CardFooter>
                <Button
                  disabled={disabled || !branch.trim() || !repo?.head}
                  onClick={() => void mutate({ kind: 'createBranch', branch: branch.trim() })}
                >
                  <GitBranch data-icon="inline-start" />
                  Criar branch
                </Button>
              </CardFooter>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Sincronizar com o origin</CardTitle>
                <CardDescription>
                  {repo?.repository ?? 'Configure o origin para um repositório do github.com.'} · A
                  autenticação Git usa a configuração existente na máquina.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  disabled={disabled || !repo?.repository}
                  onClick={() => void mutate({ kind: 'fetch' })}
                >
                  <RefreshCw data-icon="inline-start" />
                  Buscar referências
                </Button>
                <Button
                  variant="outline"
                  disabled={disabled || !repo?.repository}
                  onClick={() => void mutate({ kind: 'pull' })}
                >
                  <Download data-icon="inline-start" />
                  Atualizar branch
                </Button>
                <Button
                  disabled={disabled || !repo?.repository}
                  onClick={() => void mutate({ kind: 'push' })}
                >
                  <Upload data-icon="inline-start" />
                  Enviar branch
                </Button>
              </CardContent>
              <CardFooter>
                <p className="text-sm text-muted-foreground">
                  Sem push forçado. Atualização apenas por avanço direto, sem criar merge
                  automaticamente.
                </p>
              </CardFooter>
            </Card>
          </TabsContent>
        </Tabs>
      )}
      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!busy) setCreating(open)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo pull request</DialogTitle>
            <DialogDescription>
              {repo?.repository} · {repo?.branch} → {base || 'base'}. Será criado como rascunho.
              Envie a branch antes de continuar.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="pr-title">Título</FieldLabel>
              <Input
                id="pr-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
                disabled={busy}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="pr-base">Branch de destino</FieldLabel>
              <Input
                id="pr-base"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                maxLength={200}
                disabled={busy}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="pr-body">Descrição</FieldLabel>
              <Textarea
                id="pr-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={50000}
                disabled={busy}
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setCreating(false)}>
              Cancelar
            </Button>
            <Button
              disabled={disabled || !title.trim() || !base.trim() || base === repo?.branch}
              onClick={() => void createPull()}
            >
              Revisar e criar rascunho
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
