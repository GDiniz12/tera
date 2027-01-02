import { useId, useState } from 'react'
import { Plus, ShieldAlert, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { PermissionSelector } from '../../permission-selector'
import { DEFAULT_AGENT_SETTINGS } from '../../../../../shared/settings'
import { normalizeCommand } from '../../../../../shared/permissions'
import type { Autonomy, Settings as SettingsType } from '../../../../../shared/types'

export function AgentsTab({
  values,
  setValues,
  saving,
  save,
}: {
  values: SettingsType
  setValues: React.Dispatch<React.SetStateAction<SettingsType>>
  saving: boolean
  save: (nextValues?: SettingsType) => Promise<void>
}) {
  const formId = useId()
  const agentSettings = values.agents ?? DEFAULT_AGENT_SETTINGS
  const [allowedInput, setAllowedInput] = useState('')
  const [blockedInput, setBlockedInput] = useState('')

  async function updateAgentSettings(patch: Partial<typeof agentSettings>) {
    const next: SettingsType = {
      ...values,
      agents: { ...agentSettings, ...patch },
    }
    setValues(next)
    await save(next)
  }

  async function handleAutonomyChange(defaultAutonomy: Autonomy) {
    await updateAgentSettings({ defaultAutonomy })
  }

  async function addAllowedCommand() {
    const pattern = normalizeCommand(allowedInput)
    if (!pattern) return
    if (agentSettings.globalAllowedCommands.includes(pattern)) {
      setAllowedInput('')
      return
    }
    setAllowedInput('')
    await updateAgentSettings({
      globalAllowedCommands: [...agentSettings.globalAllowedCommands, pattern],
    })
  }

  async function removeAllowedCommand(pattern: string) {
    await updateAgentSettings({
      globalAllowedCommands: agentSettings.globalAllowedCommands.filter((item) => item !== pattern),
    })
  }

  async function addBlockedCommand() {
    const pattern = normalizeCommand(blockedInput)
    if (!pattern) return
    if (agentSettings.globalBlockedCommands.includes(pattern)) {
      setBlockedInput('')
      return
    }
    setBlockedInput('')
    await updateAgentSettings({
      globalBlockedCommands: [...agentSettings.globalBlockedCommands, pattern],
    })
  }

  async function removeBlockedCommand(pattern: string) {
    await updateAgentSettings({
      globalBlockedCommands: agentSettings.globalBlockedCommands.filter((item) => item !== pattern),
    })
  }

  async function saveInstructions() {
    await save(values)
    toast.success('Instruções globais salvas.')
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Agentes e Permissões</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Configure a autonomia padrão, regras globais de comandos e instruções complementares para
          novas conversas.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Nível de permissão padrão</CardTitle>
          <CardDescription>
            Define o modo inicial selecionado ao iniciar uma nova conversa ou execução. Você ainda
            pode alterar por conversa.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel>Autonomia padrão</FieldLabel>
              <PermissionSelector
                value={agentSettings.defaultAutonomy}
                onChange={(value) => void handleAutonomyChange(value)}
                disabled={saving}
                className="w-full max-w-sm"
              />
            </Field>
          </FieldGroup>
          {agentSettings.defaultAutonomy === 'autonomous' ? (
            <Alert>
              <ShieldAlert />
              <AlertTitle>Acesso completo ativado por padrão</AlertTitle>
              <AlertDescription>
                Novas execuções editarão arquivos e executarão comandos na pasta do projeto sem
                pedir confirmação, exceto comandos presentes na lista de bloqueados abaixo.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Comandos sempre permitidos (globais)</CardTitle>
          <CardDescription>
            Padrões herdados automaticamente por novas conversas em modo “Pedir permissão” (ex.:{' '}
            <code>pnpm test</code>, <code>git status</code>).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void addAllowedCommand()
            }}
          >
            <Input
              aria-label="Adicionar comando sempre permitido"
              value={allowedInput}
              onChange={(event) => setAllowedInput(event.target.value)}
              placeholder="Ex.: pnpm test, npm run lint, git status"
              className="min-w-0 flex-1"
              disabled={saving}
            />
            <Button type="submit" size="sm" disabled={saving || !allowedInput.trim()}>
              <Plus data-icon="inline-start" />
              Adicionar
            </Button>
          </form>
          {agentSettings.globalAllowedCommands.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {agentSettings.globalAllowedCommands.map((pattern) => (
                <Badge key={pattern} variant="secondary" className="gap-1.5 pr-1 font-mono">
                  <span>{pattern}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-4"
                    aria-label={`Remover ${pattern}`}
                    disabled={saving}
                    onClick={() => void removeAllowedCommand(pattern)}
                  >
                    <X />
                  </Button>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nenhum comando global configurado. Você também pode lembrar comandos diretamente nos
              cartões de aprovação.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Comandos bloqueados (aprovação obrigatória)</CardTitle>
          <CardDescription>
            Comandos que combinam com estes padrões sempre exigirão aprovação manual — mesmo em
            “Acesso completo” — e sobrepõem comandos permitidos.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void addBlockedCommand()
            }}
          >
            <Input
              aria-label="Adicionar comando bloqueado"
              value={blockedInput}
              onChange={(event) => setBlockedInput(event.target.value)}
              placeholder="Ex.: git push, rm -rf, docker rm"
              className="min-w-0 flex-1"
              disabled={saving}
            />
            <Button type="submit" size="sm" disabled={saving || !blockedInput.trim()}>
              <Plus data-icon="inline-start" />
              Adicionar
            </Button>
          </form>
          {agentSettings.globalBlockedCommands.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {agentSettings.globalBlockedCommands.map((pattern) => (
                <Badge key={pattern} variant="outline" className="gap-1.5 pr-1 font-mono">
                  <span>{pattern}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-4"
                    aria-label={`Remover bloqueio ${pattern}`}
                    disabled={saving}
                    onClick={() => void removeBlockedCommand(pattern)}
                  >
                    <X />
                  </Button>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nenhuma regra de bloqueio cadastrada. Útil para proteger comandos destrutivos ou de
              publicação.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Instruções complementares globais</CardTitle>
          <CardDescription>
            Enviadas como contexto adicional aos agentes. Não alteram arquivos do projeto nem
            sobrescrevem o AGENTS.md ou configurações globais das CLIs.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${formId}-global-instructions`}>
                Instruções adicionais
              </FieldLabel>
              <Textarea
                id={`${formId}-global-instructions`}
                value={agentSettings.globalInstructions}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    agents: {
                      ...(current.agents ?? DEFAULT_AGENT_SETTINGS),
                      globalInstructions: event.target.value,
                    },
                  }))
                }
                rows={5}
                placeholder="Ex.: Prefira funções puras, explique decisões arquiteturais em tópicos curtos, evite dependências extras."
              />
              <FieldDescription>
                Aplicadas a novas sessões iniciadas a partir do Tera.
              </FieldDescription>
            </Field>
          </FieldGroup>
          <Button
            type="button"
            size="sm"
            className="self-start"
            disabled={saving}
            onClick={() => void saveInstructions()}
          >
            Salvar instruções
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
