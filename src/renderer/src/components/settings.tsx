import { useId, useState } from 'react'
import { RefreshCw, ChevronDown, Download, Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Field, FieldGroup, FieldLabel, FieldDescription } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { reportError } from './common'
import type { ProviderInfo, Settings as SettingsType } from '../../../shared/types'

export function Settings({
  settings,
  providers,
  refresh,
  checking,
}: {
  settings: SettingsType
  providers: ProviderInfo[]
  refresh: () => void
  checking: boolean
}) {
  const formId = useId()
  const [values, setValues] = useState(settings)
  const [saving, setSaving] = useState(false)
  const [installing, setInstalling] = useState<string>()
  const [connecting, setConnecting] = useState<string>()
  async function connect(provider: 'codex' | 'antigravity') {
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
  async function install(provider: 'codex' | 'antigravity') {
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
  async function save() {
    setSaving(true)
    try {
      await window.tera.call('settings', values)
      refresh()
    } catch (error) {
      reportError(error)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div>
        <h1 className="text-2xl font-semibold">Provedores de IA</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          As ferramentas instaladas no seu computador aparecem aqui automaticamente.
        </p>
      </div>
      {(['codex', 'antigravity'] as const).map((provider) => {
        const info = providers.find((p) => p.provider === provider)
        return (
          <Card key={provider}>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted">
                    <img
                      className="size-6"
                      src={
                        provider === 'codex'
                          ? '/providers/openai.svg'
                          : '/providers/antigravity.svg'
                      }
                      alt=""
                    />
                  </div>
                  <div>
                    <CardTitle>
                      {provider === 'codex' ? 'ChatGPT / Codex' : 'Antigravity CLI'}
                    </CardTitle>
                    <CardDescription className="mt-1">
                      {info?.source === 'desktop'
                        ? 'Motor do aplicativo instalado'
                        : info?.source === 'custom'
                          ? 'Executável personalizado'
                          : 'CLI local'}
                      {info?.version ? ` · ${info.version}` : ''}
                    </CardDescription>
                  </div>
                </div>
                <Badge variant={info?.connected ? 'secondary' : 'outline'}>
                  {checking
                    ? 'Verificando…'
                    : info?.connected
                      ? 'Conectado'
                      : info?.available
                        ? 'Instalado'
                        : 'Não encontrado'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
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
              {!info?.available && (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    {info?.error || 'CLI ainda não detectada.'}
                  </p>
                  {provider === 'codex' && (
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
                      ? info.accountLabel
                        ? `Conectado como ${info.accountLabel}.`
                        : 'Autenticação confirmada pelo provedor.'
                      : 'Motor pronto. Conecte sua conta para iniciar conversas.'}
                  </p>
                  {!info.connected && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="self-start"
                      disabled={!!connecting}
                      onClick={() => void connect(provider)}
                    >
                      <Link2 data-icon="inline-start" />
                      {connecting === provider ? 'Conectando…' : 'Conectar'}
                    </Button>
                  )}
                </div>
              )}
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm">
                    <ChevronDown data-icon="inline-start" />
                    Configuração avançada
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-4">
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor={`${formId}-${provider}-path`}>
                        Caminho personalizado
                      </FieldLabel>
                      <Input
                        id={`${formId}-${provider}-path`}
                        value={values[`${provider}Path`]}
                        onChange={(e) =>
                          setValues((s) => ({ ...s, [`${provider}Path`]: e.target.value }))
                        }
                        placeholder="Detecção automática do aplicativo ou CLI"
                      />
                      <FieldDescription>
                        Use para substituir a detecção automática. O caminho deve apontar para o
                        executável ou entrypoint.
                      </FieldDescription>
                    </Field>
                  </FieldGroup>
                  <p className="mt-2 break-all text-xs text-muted-foreground">{info?.path}</p>
                  <Button className="mt-4" size="sm" onClick={() => void save()} disabled={saving}>
                    Salvar caminho
                  </Button>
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
