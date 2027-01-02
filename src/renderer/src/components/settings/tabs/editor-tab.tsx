import { useId, useState } from 'react'
import { Plus, RotateCcw, X } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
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
import { DEFAULT_EDITOR_SETTINGS } from '../../../../../shared/settings'
import type { EditorSettings, Settings as SettingsType } from '../../../../../shared/types'

export function EditorTab({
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
  const editor = values.editor ?? DEFAULT_EDITOR_SETTINGS
  const [patternInput, setPatternInput] = useState('')

  async function updateEditor(patch: Partial<EditorSettings>) {
    const next: SettingsType = {
      ...values,
      editor: { ...editor, ...patch },
    }
    setValues(next)
    await save(next)
  }

  async function addIgnoredPattern() {
    const trimmed = patternInput.trim()
    if (!trimmed) return
    if (editor.ignoredPatterns.includes(trimmed)) {
      setPatternInput('')
      return
    }
    setPatternInput('')
    await updateEditor({ ignoredPatterns: [...editor.ignoredPatterns, trimmed] })
  }

  async function removeIgnoredPattern(pattern: string) {
    await updateEditor({
      ignoredPatterns: editor.ignoredPatterns.filter((item) => item !== pattern),
    })
  }

  async function saveFontFamily() {
    await save(values)
    toast.success('Família da fonte do editor salva.')
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Editor</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Personalize a tipografia, formatação, salvamento automático do Monaco e os padrões
          ocultos no explorador de arquivos.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Tipografia</CardTitle>
          <CardDescription>
            As alterações de fonte, tamanho e altura de linha são aplicadas em tempo real ao editor.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${formId}-font-family`}>Família da fonte</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={`${formId}-font-family`}
                  value={editor.fontFamily}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      editor: {
                        ...(current.editor ?? DEFAULT_EDITOR_SETTINGS),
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
                {editor.fontFamily !== DEFAULT_EDITOR_SETTINGS.fontFamily ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() =>
                      void updateEditor({ fontFamily: DEFAULT_EDITOR_SETTINGS.fontFamily })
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
                <FieldLabel htmlFor={`${formId}-font-size`}>Tamanho da fonte</FieldLabel>
                <Select
                  value={String(editor.fontSize)}
                  disabled={saving}
                  onValueChange={(value) => void updateEditor({ fontSize: Number(value) })}
                >
                  <SelectTrigger id={`${formId}-font-size`}>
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
                <FieldLabel htmlFor={`${formId}-line-height`}>Altura da linha</FieldLabel>
                <Select
                  value={String(editor.lineHeight)}
                  disabled={saving}
                  onValueChange={(value) => void updateEditor({ lineHeight: Number(value) })}
                >
                  <SelectTrigger id={`${formId}-line-height`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {[16, 18, 20, 21, 22, 24, 26, 28, 32].map((height) => (
                        <SelectItem key={height} value={String(height)}>
                          {height} px
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Ligaduras tipográficas</span>
              <span className="text-xs text-muted-foreground">
                Ativa ligaduras em fontes compatíveis (ex.: Cascadia Code, Fira Code, JetBrains Mono).
              </span>
            </div>
            <Switch
              aria-label="Ligaduras tipográficas"
              checked={editor.fontLigatures}
              disabled={saving}
              onCheckedChange={(checked) => void updateEditor({ fontLigatures: checked })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Edição e exibição</CardTitle>
          <CardDescription>
            Preferências de indentação, quebra de linha, minimapa e destaque visual.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-4">
            <FieldGroup className="w-40">
              <Field>
                <FieldLabel htmlFor={`${formId}-tab-size`}>Tamanho do Tab</FieldLabel>
                <Select
                  value={String(editor.tabSize)}
                  disabled={saving}
                  onValueChange={(value) =>
                    void updateEditor({ tabSize: Number(value) as 2 | 4 | 8 })
                  }
                >
                  <SelectTrigger id={`${formId}-tab-size`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="2">2 espaços</SelectItem>
                      <SelectItem value="4">4 espaços</SelectItem>
                      <SelectItem value="8">8 espaços</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <FieldGroup className="w-44">
              <Field>
                <FieldLabel htmlFor={`${formId}-line-numbers`}>Números de linha</FieldLabel>
                <Select
                  value={editor.lineNumbers}
                  disabled={saving}
                  onValueChange={(value) =>
                    void updateEditor({
                      lineNumbers: value as EditorSettings['lineNumbers'],
                    })
                  }
                >
                  <SelectTrigger id={`${formId}-line-numbers`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="on">Ativados</SelectItem>
                      <SelectItem value="relative">Relativos</SelectItem>
                      <SelectItem value="off">Ocultos</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            <FieldGroup className="w-48">
              <Field>
                <FieldLabel htmlFor={`${formId}-line-highlight`}>Destaque de linha ativa</FieldLabel>
                <Select
                  value={editor.renderLineHighlight}
                  disabled={saving}
                  onValueChange={(value) =>
                    void updateEditor({
                      renderLineHighlight: value as EditorSettings['renderLineHighlight'],
                    })
                  }
                >
                  <SelectTrigger id={`${formId}-line-highlight`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="line">Linha</SelectItem>
                      <SelectItem value="all">Linha e margem</SelectItem>
                      <SelectItem value="gutter">Somente margem</SelectItem>
                      <SelectItem value="none">Desativado</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Inserir espaços ao pressionar Tab</span>
              <span className="text-xs text-muted-foreground">
                Quando desativado, o editor insere caracteres de tabulação reais.
              </span>
            </div>
            <Switch
              aria-label="Inserir espaços ao pressionar Tab"
              checked={editor.insertSpaces}
              disabled={saving}
              onCheckedChange={(checked) => void updateEditor({ insertSpaces: checked })}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Quebra automática de linha (Word Wrap)</span>
              <span className="text-xs text-muted-foreground">
                Ajusta linhas longas à largura visível do editor.
              </span>
            </div>
            <Switch
              aria-label="Quebra automática de linha"
              checked={editor.wordWrap === 'on'}
              disabled={saving}
              onCheckedChange={(checked) =>
                void updateEditor({ wordWrap: checked ? 'on' : 'off' })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Exibir minimapa</span>
              <span className="text-xs text-muted-foreground">
                Mostra a pré-visualização compacta do arquivo na lateral direita do editor.
              </span>
            </div>
            <Switch
              aria-label="Exibir minimapa"
              checked={editor.minimap}
              disabled={saving}
              onCheckedChange={(checked) => void updateEditor({ minimap: checked })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Salvamento automático</CardTitle>
          <CardDescription>
            O salvamento automático respeita a verificação de revisão SHA-256 e nunca sobrescreve
            arquivos alterados externamente.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-4">
          <FieldGroup className="w-56">
            <Field>
              <FieldLabel htmlFor={`${formId}-auto-save`}>Modo de salvamento</FieldLabel>
              <Select
                value={editor.autoSave}
                disabled={saving}
                onValueChange={(value) =>
                  void updateEditor({ autoSave: value as EditorSettings['autoSave'] })
                }
              >
                <SelectTrigger id={`${formId}-auto-save`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="off">Desativado (Ctrl+S manual)</SelectItem>
                    <SelectItem value="afterDelay">Após atraso</SelectItem>
                    <SelectItem value="onFocusChange">Ao sair do editor</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </FieldGroup>
          {editor.autoSave === 'afterDelay' ? (
            <FieldGroup className="w-44">
              <Field>
                <FieldLabel htmlFor={`${formId}-auto-save-delay`}>Atraso</FieldLabel>
                <Select
                  value={String(editor.autoSaveDelayMs)}
                  disabled={saving}
                  onValueChange={(value) => void updateEditor({ autoSaveDelayMs: Number(value) })}
                >
                  <SelectTrigger id={`${formId}-auto-save-delay`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="500">0,5 segundo</SelectItem>
                      <SelectItem value="1000">1 segundo</SelectItem>
                      <SelectItem value="2000">2 segundos</SelectItem>
                      <SelectItem value="5000">5 segundos</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Padrões ignorados no explorador</CardTitle>
          <CardDescription>
            Pastas e arquivos ocultados na árvore e na busca de arquivos (aceita curingas como{' '}
            <code>*.log</code>). A pasta <code>.git</code> e links simbólicos permanecem sempre
            protegidos.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void addIgnoredPattern()
            }}
          >
            <Input
              aria-label="Adicionar padrão ignorado"
              value={patternInput}
              onChange={(event) => setPatternInput(event.target.value)}
              placeholder="Ex.: .next, coverage, *.log"
              className="min-w-0 flex-1"
              disabled={saving}
            />
            <Button type="submit" size="sm" disabled={saving || !patternInput.trim()}>
              <Plus data-icon="inline-start" />
              Adicionar
            </Button>
          </form>
          {editor.ignoredPatterns.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {editor.ignoredPatterns.map((pattern) => (
                <Badge key={pattern} variant="secondary" className="gap-1.5 pr-1 font-mono">
                  <span>{pattern}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-4"
                    aria-label={`Remover padrão ${pattern}`}
                    disabled={saving}
                    onClick={() => void removeIgnoredPattern(pattern)}
                  >
                    <X />
                  </Button>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nenhum padrão adicional configurado. Apenas <code>.git</code> e links simbólicos estão
              ocultos.
            </p>
          )}
          <FieldDescription>
            As alterações refletem na próxima listagem ou busca de arquivos.
          </FieldDescription>
        </CardContent>
      </Card>
    </div>
  )
}
