import { useEffect, useId, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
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
import { DEFAULT_TERMINAL_SETTINGS } from '../../../../../shared/settings'
import type {
  Settings as SettingsType,
  TerminalProfile,
  TerminalSettings,
} from '../../../../../shared/types'

export function TerminalTab({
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
  const terminal = values.terminal ?? DEFAULT_TERMINAL_SETTINGS
  const [profiles, setProfiles] = useState<TerminalProfile[]>([])

  useEffect(() => {
    let mounted = true
    void window.tera
      .call('terminalProfiles', undefined)
      .then((list) => {
        if (mounted) setProfiles(list)
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

  async function updateTerminal(patch: Partial<TerminalSettings>) {
    const next: SettingsType = {
      ...values,
      terminal: { ...terminal, ...patch },
    }
    setValues(next)
    await save(next)
  }

  async function saveFontFamily() {
    await save(values)
    toast.success('Família da fonte do terminal salva.')
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Terminal</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Configure o shell padrão, aparência, cursor, histórico e comportamento de cópia do
          terminal integrado.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Shell padrão</CardTitle>
          <CardDescription>
            Define qual shell será aberto por padrão ao criar novas sessões no terminal do projeto.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${formId}-default-profile`}>Perfil de shell</FieldLabel>
              <Select
                value={terminal.defaultProfileId || '__auto__'}
                disabled={saving}
                onValueChange={(value) =>
                  void updateTerminal({ defaultProfileId: value === '__auto__' ? '' : value })
                }
              >
                <SelectTrigger id={`${formId}-default-profile`} className="w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="__auto__">Automático (padrão do sistema)</SelectItem>
                    {profiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id}>
                        {profile.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>
                Perfis detectados automaticamente nesta máquina ({profiles.length}).
              </FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tipografia e cursor</CardTitle>
          <CardDescription>
            Aplicadas imediatamente às sessões de terminal abertas.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${formId}-terminal-font`}>Família da fonte</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={`${formId}-terminal-font`}
                  value={terminal.fontFamily}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      terminal: {
                        ...(current.terminal ?? DEFAULT_TERMINAL_SETTINGS),
                        fontFamily: event.target.value,
                      },
                    }))
                  }
                  className="min-w-0 flex-1 font-mono text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => void saveFontFamily()}
                >
                  Salvar
                </Button>
                {terminal.fontFamily !== DEFAULT_TERMINAL_SETTINGS.fontFamily ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() =>
                      void updateTerminal({ fontFamily: DEFAULT_TERMINAL_SETTINGS.fontFamily })
                    }
                  >
                    <RotateCcw data-icon="inline-start" />
                    Padrão
                  </Button>
                ) : null}
              </div>
            </Field>
          </FieldGroup>
          <div className="flex flex-wrap gap-4">
            <FieldGroup className="w-40">
              <Field>
                <FieldLabel htmlFor={`${formId}-terminal-size`}>Tamanho da fonte</FieldLabel>
                <Select
                  value={String(terminal.fontSize)}
                  disabled={saving}
                  onValueChange={(value) => void updateTerminal({ fontSize: Number(value) })}
                >
                  <SelectTrigger id={`${formId}-terminal-size`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {[11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map((size) => (
                        <SelectItem key={size} value={String(size)}>
                          {size} px
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <FieldGroup className="w-40">
              <Field>
                <FieldLabel htmlFor={`${formId}-terminal-lh`}>Altura da linha</FieldLabel>
                <Select
                  value={String(terminal.lineHeight)}
                  disabled={saving}
                  onValueChange={(value) => void updateTerminal({ lineHeight: Number(value) })}
                >
                  <SelectTrigger id={`${formId}-terminal-lh`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="1.1">1.1</SelectItem>
                      <SelectItem value="1.2">1.2</SelectItem>
                      <SelectItem value="1.35">1.35 (padrão)</SelectItem>
                      <SelectItem value="1.5">1.5</SelectItem>
                      <SelectItem value="1.75">1.75</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <FieldGroup className="w-44">
              <Field>
                <FieldLabel htmlFor={`${formId}-cursor-style`}>Estilo do cursor</FieldLabel>
                <Select
                  value={terminal.cursorStyle}
                  disabled={saving}
                  onValueChange={(value) =>
                    void updateTerminal({
                      cursorStyle: value as TerminalSettings['cursorStyle'],
                    })
                  }
                >
                  <SelectTrigger id={`${formId}-cursor-style`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="bar">Barra vertical</SelectItem>
                      <SelectItem value="block">Bloco</SelectItem>
                      <SelectItem value="underline">Sublinhado</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Cursor piscante</span>
              <span className="text-xs text-muted-foreground">
                Alterna a animação de piscar do cursor no terminal.
              </span>
            </div>
            <Switch
              aria-label="Cursor piscante"
              checked={terminal.cursorBlink}
              disabled={saving}
              onCheckedChange={(checked) => void updateTerminal({ cursorBlink: checked })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Histórico e interação</CardTitle>
          <CardDescription>
            Controle o limite de linhas em memória e o comportamento de seleção e atalhos.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-4">
            <FieldGroup className="w-48">
              <Field>
                <FieldLabel htmlFor={`${formId}-scrollback`}>Histórico (scrollback)</FieldLabel>
                <Select
                  value={String(terminal.scrollback)}
                  disabled={saving}
                  onValueChange={(value) => void updateTerminal({ scrollback: Number(value) })}
                >
                  <SelectTrigger id={`${formId}-scrollback`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="1000">1.000 linhas</SelectItem>
                      <SelectItem value="5000">5.000 linhas (padrão)</SelectItem>
                      <SelectItem value="10000">10.000 linhas</SelectItem>
                      <SelectItem value="25000">25.000 linhas</SelectItem>
                      <SelectItem value="50000">50.000 linhas</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <FieldGroup className="w-64">
              <Field>
                <FieldLabel htmlFor={`${formId}-ctrl-c`}>Comportamento de Ctrl+C</FieldLabel>
                <Select
                  value={terminal.ctrlCBehavior}
                  disabled={saving}
                  onValueChange={(value) =>
                    void updateTerminal({
                      ctrlCBehavior: value as TerminalSettings['ctrlCBehavior'],
                    })
                  }
                >
                  <SelectTrigger id={`${formId}-ctrl-c`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="smart">Inteligente (copia se houver seleção)</SelectItem>
                      <SelectItem value="sigint">Sempre enviar SIGINT (Ctrl+Shift+C copia)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Copiar automaticamente ao selecionar</span>
              <span className="text-xs text-muted-foreground">
                Copia o texto para a área de transferência assim que uma seleção é concluída.
              </span>
            </div>
            <Switch
              aria-label="Copiar automaticamente ao selecionar"
              checked={terminal.copyOnSelection}
              disabled={saving}
              onCheckedChange={(checked) => void updateTerminal({ copyOnSelection: checked })}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
