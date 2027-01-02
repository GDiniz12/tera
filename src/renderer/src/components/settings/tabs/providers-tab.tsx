import { useEffect, useId, useState } from 'react'
import {
  RefreshCw,
  ChevronDown,
  Download,
  Link2,
  FolderOpen,
  RotateCcw,
  KeyRound,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Field, FieldGroup, FieldLabel, FieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { reportError } from '../../common'
import { ModelSelector, type ModelSelection } from '../../model-selector'
import { PROVIDER_META, PROVIDER_ORDER, providerIcon, providerTitle } from '../../../lib/providers'
import { DEFAULT_PROVIDER_SETTINGS } from '../../../../../shared/settings'
import type {
  LocalApiKeyStatus,
  Provider,
  ProviderInfo,
  Settings as SettingsType,
} from '../../../../../shared/types'

function settingKeyForProvider(
  provider: Provider,
): 'codexPath' | 'antigravityPath' | 'opencodePath' | 'claudePath' | 'localBaseUrl' {
  switch (provider) {
    case 'codex':
      return 'codexPath'
    case 'antigravity':
      return 'antigravityPath'
    case 'opencode':
      return 'opencodePath'
    case 'claude':
      return 'claudePath'
    case 'local':
      return 'localBaseUrl'
  }
}

function sourceDescription(provider: Provider, info?: ProviderInfo): string {
  if (provider === 'local') {
    if (info?.source === 'custom') return 'Servidor personalizado'
    if (info?.local?.activeRuntime) return `Detectado automaticamente (${info.local.activeRuntime})`
    if (info?.local?.status === 'installed-stopped') return 'Detectado na máquina (servidor parado)'
    return 'Detecção automática (Ollama, LM Studio, llama.cpp)'
  }
  if (info?.source === 'desktop') return 'Motor do aplicativo instalado'
  if (info?.source === 'custom') return 'Executável personalizado'
  return 'CLI local'
}

function providerStatusBadge(
  provider: Provider,
  info: ProviderInfo | undefined,
  checking: boolean,
): { label: string; variant: 'secondary' | 'outline' } {
  if (checking) return { label: 'Verificando…', variant: 'outline' }
  if (info?.connected) return { label: 'Conectado', variant: 'secondary' }
  if (info?.available) {
    return { label: provider === 'local' ? 'Sem modelos' : 'Instalado', variant: 'outline' }
  }
  if (provider === 'local' && info?.local?.status === 'installed-stopped') {
    return { label: 'Instalado (parado)', variant: 'outline' }
  }
  return { label: 'Não encontrado', variant: 'outline' }
}

const LOGOUT_HINTS: Record<Exclude<Provider, 'local'>, string> = {
  codex: 'Para desconectar sua conta sem alterar configurações pelo Tera, execute "codex logout" no terminal ou saia pelo aplicativo ChatGPT/Codex.',
  antigravity: 'Para desconectar sua conta, saia pela própria CLI do Antigravity/Gemini ou remova suas credenciais oficiais da CLI.',
  claude: 'Para desconectar sua conta, execute "claude /logout" no terminal.',
  opencode: 'Para desconectar ou trocar credenciais, gerencie sua autenticação diretamente no OpenCode Desktop ou na CLI do OpenCode.',
}

const PROTOCOL_LABELS: Record<Provider, string> = {
  codex: 'Codex app-server (JSON-RPC/stdio)',
  antigravity: 'ACP (Agent Client Protocol)',
  claude: 'Claude CLI stream-json',
  opencode: 'ACP (Agent Client Protocol)',
  local: 'HTTP OpenAI-compatible / Ollama API',
}

export function ProvidersTab({
  values,
  setValues,
  providers,
  refresh,
  checking,
  saving,
  save,
}: {
  values: SettingsType
  setValues: React.Dispatch<React.SetStateAction<SettingsType>>
  providers: ProviderInfo[]
  refresh: () => void
  checking: boolean
  saving: boolean
  save: (nextValues?: SettingsType) => Promise<void>
}) {
  const formId = useId()
  const [installing, setInstalling] = useState<string>()
  const [connecting, setConnecting] = useState<string>()
  const [apiKeyStatus, setApiKeyStatus] = useState<LocalApiKeyStatus>()
  const [apiKeyDraft, setApiKeyDraft] = useState('')
  const [savingApiKey, setSavingApiKey] = useState(false)

  const providerSettings = values.providers ?? DEFAULT_PROVIDER_SETTINGS

  useEffect(() => {
    let mounted = true
    void window.tera
      .call('localApiKeyStatus', undefined)
      .then((status) => {
        if (mounted) setApiKeyStatus(status)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  async function updateProviderSettings(patch: Partial<typeof providerSettings>) {
    const next: SettingsType = {
      ...values,
      providers: { ...providerSettings, ...patch },
    }
    setValues(next)
    await save(next)
  }

  async function connect(provider: Provider) {
    setConnecting(provider)
    try {
      await window.tera.call('connectProvider', { provider })
      refresh()
    } catch (error) {
      reportError(error)
    } finally {
      setConnecting(undefined)
    }
  }

  async function install(provider: Provider) {
    setInstalling(provider)
    try {
      await window.tera.call('installProvider', { provider })
      refresh()
    } catch (error) {
      reportError(error)
    } finally {
      setInstalling(undefined)
    }
  }

  async function selectLocalUrl(url: string) {
    const next = { ...values, localBaseUrl: url }
    setValues(next)
    await save(next)
  }

  async function pickExecutablePath(provider: Exclude<Provider, 'local'>) {
    try {
      const selected = await window.tera.call('pickExecutable', {
        title: `Selecionar executável — ${providerTitle(provider)}`,
      })
      if (!selected) return
      const key = settingKeyForProvider(provider)
      const next = { ...values, [key]: selected }
      setValues(next)
      await save(next)
      toast.success('Caminho atualizado.')
    } catch (error) {
      reportError(error)
    }
  }

  async function resetProviderPath(provider: Provider) {
    const key = settingKeyForProvider(provider)
    const next = { ...values, [key]: '' }
    setValues(next)
    await save(next)
    toast.success('Detecção automática restaurada.')
  }

  async function toggleHiddenProvider(provider: Provider, visible: boolean) {
    const hidden = new Set(providerSettings.hiddenProviders)
    if (visible) hidden.delete(provider)
    else hidden.add(provider)
    await updateProviderSettings({ hiddenProviders: [...hidden] })
  }

  async function handleSaveApiKey() {
    if (!apiKeyDraft.trim()) return
    setSavingApiKey(true)
    try {
      const status = await window.tera.call('setLocalApiKey', { apiKey: apiKeyDraft.trim() })
      setApiKeyStatus(status)
      setApiKeyDraft('')
      toast.success('Chave de API salva com criptografia do sistema.')
      refresh()
    } catch (error) {
      reportError(error)
    } finally {
      setSavingApiKey(false)
    }
  }

  async function handleClearApiKey() {
    setSavingApiKey(true)
    try {
      const status = await window.tera.call('setLocalApiKey', { apiKey: null })
      setApiKeyStatus(status)
      setApiKeyDraft('')
      toast.success('Chave de API removida do armazenamento local.')
      refresh()
    } catch (error) {
      reportError(error)
    } finally {
      setSavingApiKey(false)
    }
  }

  const defaultSelection: ModelSelection | null =
    providerSettings.defaultProvider && providerSettings.defaultModel
      ? {
          provider: providerSettings.defaultProvider,
          model: providerSettings.defaultModel,
          ...(providerSettings.defaultEffort ? { effort: providerSettings.defaultEffort } : {}),
        }
      : null

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Provedores de IA</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Gerencie as CLIs, aplicativos integrados e servidores locais usados pelos agentes no Tera.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Padrões de execução e cotas</CardTitle>
          <CardDescription>
            Defina o modelo inicial sugerido em novas conversas e controle os indicadores de cota na
            barra lateral.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel>Provedor e modelo padrão</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                <ModelSelector
                  providers={providers}
                  value={defaultSelection}
                  disabled={saving}
                  onChange={(selection) =>
                    void updateProviderSettings({
                      defaultProvider: selection.provider,
                      defaultModel: selection.model,
                      defaultEffort: selection.effort ?? '',
                    })
                  }
                  className="max-w-sm"
                />
                {defaultSelection ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() =>
                      void updateProviderSettings({
                        defaultProvider: '',
                        defaultModel: '',
                        defaultEffort: '',
                      })
                    }
                  >
                    <RotateCcw data-icon="inline-start" />
                    Usar automático
                  </Button>
                ) : null}
              </div>
              <FieldDescription>
                Quando não definido, o Tera escolhe automaticamente o primeiro provedor conectado.
              </FieldDescription>
            </Field>
          </FieldGroup>
          <Separator />
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Exibir indicadores de cota na barra lateral</span>
              <span className="text-xs text-muted-foreground">
                Mostra o consumo restante de Codex e Antigravity no rodapé da barra lateral.
              </span>
            </div>
            <Switch
              aria-label="Exibir indicadores de cota na barra lateral"
              checked={providerSettings.showQuotaIndicators}
              disabled={saving}
              onCheckedChange={(checked) =>
                void updateProviderSettings({ showQuotaIndicators: checked })
              }
            />
          </div>
          {providerSettings.showQuotaIndicators ? (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${formId}-quota-interval`}>
                  Intervalo de atualização das cotas
                </FieldLabel>
                <Select
                  value={String(providerSettings.quotaRefreshSeconds)}
                  disabled={saving}
                  onValueChange={(value) =>
                    void updateProviderSettings({ quotaRefreshSeconds: Number(value) })
                  }
                >
                  <SelectTrigger id={`${formId}-quota-interval`} className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="30">A cada 30 segundos</SelectItem>
                      <SelectItem value="60">A cada 1 minuto</SelectItem>
                      <SelectItem value="120">A cada 2 minutos</SelectItem>
                      <SelectItem value="300">A cada 5 minutos</SelectItem>
                      <SelectItem value="600">A cada 10 minutos</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          ) : null}
        </CardContent>
      </Card>

      {PROVIDER_ORDER.map((provider) => {
        const info = providers.find((p) => p.provider === provider)
        const meta = PROVIDER_META[provider]
        const settingKey = settingKeyForProvider(provider)
        const isLocal = provider === 'local'
        const isHidden = providerSettings.hiddenProviders.includes(provider)
        const statusBadge = providerStatusBadge(provider, info, checking)
        const localRuntimes = isLocal ? (info?.local?.runtimes ?? []) : []
        const localModels = isLocal ? (info?.local?.installedModels ?? []) : []
        const visibleLocalModels = localModels.slice(0, 8)
        const hiddenLocalModelsCount = Math.max(0, localModels.length - visibleLocalModels.length)
        return (
          <Card key={provider}>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted">
                    <img className="size-6" src={providerIcon(provider)} alt="" />
                  </div>
                  <div>
                    <CardTitle>{providerTitle(provider)}</CardTitle>
                    <CardDescription className="mt-1">
                      {sourceDescription(provider, info)}
                      {info?.version ? ` · ${info.version}` : ''}
                    </CardDescription>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {isHidden ? <Badge variant="outline">Oculto</Badge> : null}
                  <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4 rounded-md border bg-muted/20 px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  Exibir este provedor no seletor de modelos
                </span>
                <Switch
                  size="sm"
                  aria-label={`Exibir ${providerTitle(provider)} no seletor de modelos`}
                  checked={!isHidden}
                  disabled={saving}
                  onCheckedChange={(checked) => void toggleHiddenProvider(provider, checked)}
                />
              </div>

              {provider === 'codex' && (
                <p className="text-sm text-muted-foreground">
                  {info?.desktop?.status === 'detected'
                    ? info.source === 'desktop'
                      ? 'Aplicativo ChatGPT/Codex detectado no Windows. O Tera usa seu motor integrado, sem instalar uma CLI separada. A conta é confirmada pelo motor; as conversas do aplicativo não são importadas.'
                      : info.desktop.runtimePath
                        ? 'Aplicativo ChatGPT/Codex detectado. O caminho personalizado tem prioridade; deixe-o vazio para usar o motor do aplicativo.'
                        : 'Aplicativo ChatGPT/Codex detectado, mas esta instalação não contém um motor Codex acessível. Somente o aplicativo instalado não habilita execuções no Tera.'
                    : info?.desktop?.status === 'error'
                      ? 'Não foi possível consultar os aplicativos do Windows. A detecção da CLI continua disponível.'
                      : info?.desktop?.status === 'unsupported'
                        ? 'A detecção do aplicativo está disponível no Windows. Neste sistema, use a CLI.'
                        : 'A detecção procura ChatGPT/Codex instalado pela Microsoft Store. Quando disponível, seu motor integrado dispensa instalar a CLI separadamente.'}
                </p>
              )}
              {provider === 'opencode' && (
                <p className="text-sm text-muted-foreground">
                  {info?.desktop?.status === 'detected'
                    ? info.source === 'desktop'
                      ? 'Aplicativo OpenCode Desktop detectado. O Tera usa seu motor integrado (opencode-cli), sem precisar instalar a CLI separadamente, conectando diretamente aos modelos do OpenCode.'
                      : info.desktop.runtimePath
                        ? 'Aplicativo OpenCode Desktop detectado. O caminho personalizado tem prioridade; deixe-o vazio para usar o motor do aplicativo.'
                        : 'Aplicativo OpenCode Desktop detectado, mas esta instalação não contém um motor opencode-cli acessível. Somente o aplicativo instalado não habilita execuções no Tera.'
                    : info?.desktop?.status === 'error'
                      ? 'Não foi possível verificar o aplicativo OpenCode Desktop. A detecção da CLI continua disponível.'
                      : 'A detecção procura o aplicativo OpenCode Desktop instalado e, como alternativa, a CLI do OpenCode. Quando o aplicativo está disponível com motor integrado, dispensa instalar a CLI separadamente.'}
                </p>
              )}
              {provider === 'local' && (
                <p className="text-sm text-muted-foreground">
                  Detecta servidores locais em execução e instalações de modelos na máquina (Ollama,
                  LM Studio, llama.cpp, vLLM, Jan e GPT4All). Os modelos locais atuam como agente de
                  código no projeto respeitando as permissões do Tera.
                </p>
              )}
              {isLocal && localRuntimes.length > 0 && (
                <div className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3">
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Detectado nesta máquina
                    </span>
                    <div className="flex flex-col gap-2">
                      {localRuntimes.map((runtime) => {
                        const isRunning = runtime.status === 'running'
                        const isActiveServer = Boolean(runtime.url && runtime.url === info?.path)
                        const activeCount = runtime.activeModels?.length ?? 0
                        return (
                          <div
                            key={`${runtime.id}-${runtime.url ?? runtime.installedPath ?? runtime.label}`}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="text-sm font-medium">{runtime.label}</span>
                              <Badge variant={isRunning ? 'secondary' : 'outline'}>
                                {isRunning ? 'Rodando' : 'Instalado (parado)'}
                              </Badge>
                              {runtime.url && (
                                <span className="text-xs text-muted-foreground">{runtime.url}</span>
                              )}
                              {runtime.models.length > 0 && (
                                <span className="text-xs text-muted-foreground">
                                  · {runtime.models.length}{' '}
                                  {runtime.models.length === 1 ? 'modelo' : 'modelos'}
                                  {activeCount > 0 ? ` (${activeCount} em memória)` : ''}
                                </span>
                              )}
                            </div>
                            {isRunning && runtime.url && !isActiveServer && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={saving}
                                onClick={() => void selectLocalUrl(runtime.url!)}
                              >
                                Usar servidor
                              </Button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  {visibleLocalModels.length > 0 && (
                    <>
                      <Separator />
                      <div className="flex flex-col gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          {info?.connected
                            ? 'Modelos locais disponíveis'
                            : 'Modelos locais encontrados no disco'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {visibleLocalModels.map((model) => (
                            <Badge key={model} variant="outline" className="font-normal">
                              {model}
                            </Badge>
                          ))}
                          {hiddenLocalModelsCount > 0 && (
                            <Badge variant="outline" className="font-normal">
                              +{hiddenLocalModelsCount} mais
                            </Badge>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
              {!info?.available && (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    {info?.error ||
                      (isLocal ? 'Servidor local não detectado.' : 'CLI ainda não detectada.')}
                  </p>
                  {meta.installable && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="self-start"
                      disabled={!!installing}
                      onClick={() => void install(provider)}
                    >
                      <Download data-icon="inline-start" />
                      {installing === provider ? 'Instalando…' : 'Instalar CLI'}
                    </Button>
                  )}
                </div>
              )}
              {info?.available && (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    {info.connected
                      ? isLocal
                        ? `${info.accountLabel || 'Servidor local'} · ${info.models.length} ${info.models.length === 1 ? 'modelo disponível' : 'modelos disponíveis'}.`
                        : info.accountLabel
                          ? `Conectado como ${info.accountLabel}.`
                          : 'Autenticação confirmada pelo provedor.'
                      : isLocal
                        ? info.error ||
                          'Servidor encontrado, mas nenhum modelo está carregado. Carregue um modelo no Ollama ou LM Studio e clique em Verificar novamente.'
                        : 'Motor pronto. Conecte sua conta para iniciar conversas.'}
                  </p>
                  {!isLocal && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant={info.connected ? 'outline' : 'secondary'}
                        size="sm"
                        disabled={!!connecting}
                        onClick={() => void connect(provider)}
                      >
                        <Link2 data-icon="inline-start" />
                        {connecting === provider
                          ? 'Conectando…'
                          : info.connected
                            ? 'Reautenticar'
                            : 'Conectar'}
                      </Button>
                    </div>
                  )}
                </div>
              )}
              <Collapsible
                defaultOpen={
                  isLocal && !info?.available && info?.local?.status !== 'installed-stopped'
                }
              >
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <ChevronDown data-icon="inline-start" />
                    {isLocal ? 'Configurar servidor local e diagnóstico' : 'Configuração avançada e diagnóstico'}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="flex flex-col gap-4 pt-4">
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor={`${formId}-${provider}-config`}>
                        {isLocal ? 'URL do servidor local' : 'Caminho personalizado'}
                      </FieldLabel>
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          id={`${formId}-${provider}-config`}
                          value={values[settingKey]}
                          onChange={(e) =>
                            setValues((s) => ({ ...s, [settingKey]: e.target.value }))
                          }
                          placeholder={
                            isLocal
                              ? 'http://127.0.0.1:11434 (Ollama) ou http://127.0.0.1:1234/v1 (LM Studio)'
                              : 'Detecção automática do aplicativo ou CLI'
                          }
                          className="min-w-0 flex-1"
                        />
                        {!isLocal ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={saving}
                            onClick={() => void pickExecutablePath(provider)}
                          >
                            <FolderOpen data-icon="inline-start" />
                            Escolher
                          </Button>
                        ) : null}
                      </div>
                      <FieldDescription>
                        {isLocal
                          ? 'Deixe vazio para detectar automaticamente Ollama (:11434), LM Studio (:1234), llama.cpp (:8080), vLLM (:8000), Jan (:1337) ou GPT4All (:4891).'
                          : 'Use para substituir a detecção automática. O caminho deve apontar para o executável ou entrypoint.'}
                      </FieldDescription>
                    </Field>
                  </FieldGroup>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" onClick={() => void save()} disabled={saving}>
                      {isLocal ? 'Salvar URL' : 'Salvar caminho'}
                    </Button>
                    {values[settingKey] ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() => void resetProviderPath(provider)}
                      >
                        <RotateCcw data-icon="inline-start" />
                        Restaurar detecção automática
                      </Button>
                    ) : null}
                  </div>

                  {isLocal ? (
                    <>
                      <Separator />
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex flex-col gap-1">
                          <span className="text-sm font-medium">
                            Iniciar servidor local automaticamente
                          </span>
                          <span className="text-xs text-muted-foreground">
                            Inicia Ollama ou LM Studio ao começar uma conversa se estiver instalado e
                            parado.
                          </span>
                        </div>
                        <Switch
                          aria-label="Iniciar servidor local automaticamente"
                          checked={providerSettings.autoStartLocalServer}
                          disabled={saving}
                          onCheckedChange={(checked) =>
                            void updateProviderSettings({ autoStartLocalServer: checked })
                          }
                        />
                      </div>
                      <FieldGroup>
                        <Field>
                          <FieldLabel htmlFor={`${formId}-local-timeout`}>
                            Tempo limite de comandos em modelos locais
                          </FieldLabel>
                          <Select
                            value={String(providerSettings.localTimeoutMs)}
                            disabled={saving}
                            onValueChange={(value) =>
                              void updateProviderSettings({ localTimeoutMs: Number(value) })
                            }
                          >
                            <SelectTrigger id={`${formId}-local-timeout`} className="w-48">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                <SelectItem value="30000">30 segundos</SelectItem>
                                <SelectItem value="60000">1 minuto</SelectItem>
                                <SelectItem value="120000">2 minutos</SelectItem>
                                <SelectItem value="300000">5 minutos</SelectItem>
                                <SelectItem value="600000">10 minutos</SelectItem>
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        </Field>
                      </FieldGroup>
                      <Separator />
                      <FieldGroup>
                        <Field>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <FieldLabel htmlFor={`${formId}-local-api-key`}>
                              Chave de API do servidor local (opcional)
                            </FieldLabel>
                            <Badge variant={apiKeyStatus?.configured ? 'secondary' : 'outline'}>
                              {apiKeyStatus?.source === 'safeStorage'
                                ? 'Salva com criptografia do SO'
                                : apiKeyStatus?.source === 'env'
                                  ? 'Via TERA_LOCAL_API_KEY'
                                  : 'Não configurada'}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Input
                              id={`${formId}-local-api-key`}
                              type="password"
                              value={apiKeyDraft}
                              onChange={(e) => setApiKeyDraft(e.target.value)}
                              placeholder="Nova chave (nunca armazenada em texto puro)"
                              className="min-w-0 flex-1"
                              disabled={savingApiKey || apiKeyStatus?.encryptionAvailable === false}
                            />
                            <Button
                              type="button"
                              size="sm"
                              disabled={savingApiKey || !apiKeyDraft.trim()}
                              onClick={() => void handleSaveApiKey()}
                            >
                              <KeyRound data-icon="inline-start" />
                              Salvar chave
                            </Button>
                            {apiKeyStatus?.source === 'safeStorage' ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={savingApiKey}
                                onClick={() => void handleClearApiKey()}
                              >
                                <Trash2 data-icon="inline-start" />
                                Remover
                              </Button>
                            ) : null}
                          </div>
                          <FieldDescription>
                            Armazenada via safeStorage do Electron fora do SQLite e nunca registrada
                            em logs. Se removida, o Tera usa TERA_LOCAL_API_KEY do ambiente como
                            alternativa.
                          </FieldDescription>
                        </Field>
                      </FieldGroup>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">{LOGOUT_HINTS[provider]}</p>
                  )}

                  <Separator />
                  <div className="flex flex-col gap-1.5 rounded-md border bg-muted/20 p-3 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Diagnóstico</span>
                    <span>Protocolo esperado: {PROTOCOL_LABELS[provider]}</span>
                    <span>
                      Status do protocolo:{' '}
                      {info?.available ? 'Compatível' : 'Indisponível ou não verificado'}
                    </span>
                    {info?.version ? <span>Versão detectada: {info.version}</span> : null}
                    {info?.path ? (
                      <span className="break-all">Caminho resolvido: {info.path}</span>
                    ) : null}
                    {info?.error ? <span className="break-words">Detalhe: {info.error}</span> : null}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </CardContent>
          </Card>
        )
      })}
      <Button variant="outline" className="self-start" onClick={refresh} disabled={checking}>
        <RefreshCw data-icon="inline-start" />
        Verificar novamente
      </Button>
    </div>
  )
}
