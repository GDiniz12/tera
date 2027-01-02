import { useEffect, useMemo, useState } from 'react'
import { Copy, Plus, Sparkles, Trash2 } from 'lucide-react'
import { cn } from 'cn'
import { isValidCron } from '../../../shared/cron'
import type {
  Autonomy,
  Bot,
  BotAvatarConfig,
  BotHistoryMode,
  Project,
  ProviderInfo,
  Settings,
} from '../../../shared/types'
import { BOT_TEMPLATES, type BotTemplate } from '@/lib/bot-templates'
import { filterVisibleProviders } from '@/lib/model-catalog'
import {
  BloubAvatar,
  COLOR_LABELS,
  COLORS,
  EXPRESSION_LABELS,
  EXPRESSIONS,
  SHAPE_LABELS,
  SHAPES,
} from './bloub-avatar'
import { BotScheduleEditor } from './bot-schedule-editor'
import { defaultModelSelection, ModelSelector, type ModelSelection } from './model-selector'
import { PermissionSelector } from './permission-selector'
import { reportError } from './common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { toast } from 'sonner'

interface DraftRoutine {
  id?: string
  localKey: string
  name: string
  prompt: string
  cron: string
  enabled: boolean
  historyMode?: BotHistoryMode
}

function defaultAvatar(): BotAvatarConfig {
  return { shape: 'cercle', color: 'creme', expression: 'neutre' }
}

export function BotEditorDialog({
  open,
  onOpenChange,
  projectId,
  bot,
  providers,
  settings,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  bot?: Bot | null
  providers: ProviderInfo[]
  settings?: Settings
  onSaved?: (saved: Bot) => void
}) {
  const visibleProviders = useMemo(
    () => filterVisibleProviders(providers, settings?.providers?.hiddenProviders),
    [providers, settings?.providers?.hiddenProviders],
  )
  const fallbackModel = useMemo(
    () => defaultModelSelection(visibleProviders, settings?.providers),
    [visibleProviders, settings?.providers],
  )

  const [tab, setTab] = useState<'identity' | 'routines'>('identity')
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [avatar, setAvatar] = useState<BotAvatarConfig>(defaultAvatar)
  const [selection, setSelection] = useState<ModelSelection | null>(null)
  const [autonomy, setAutonomy] = useState<Autonomy>('approve')
  const [historyMode, setHistoryMode] = useState<BotHistoryMode>('isolated')
  const [enabled, setEnabled] = useState(true)
  const [routines, setRoutines] = useState<DraftRoutine[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setTab('identity')
    if (bot) {
      setName(bot.name)
      setRole(bot.role)
      setDescription(bot.description)
      setInstructions(bot.instructions)
      setAvatar({ ...bot.avatar })
      setSelection({ provider: bot.provider, model: bot.model, effort: bot.effort })
      setAutonomy(bot.autonomy)
      setHistoryMode(bot.historyMode)
      setEnabled(bot.enabled)
      setRoutines(
        bot.routines.map((r) => ({
          id: r.id,
          localKey: r.id,
          name: r.name,
          prompt: r.prompt,
          cron: r.cron,
          enabled: r.enabled,
          historyMode: r.historyMode,
        })),
      )
    } else {
      setName('')
      setRole('')
      setDescription('')
      setInstructions('')
      setAvatar(defaultAvatar())
      setSelection(fallbackModel)
      setAutonomy(settings?.agents?.defaultAutonomy ?? 'approve')
      setHistoryMode('isolated')
      setEnabled(true)
      setRoutines([])
    }
  }, [open, bot, fallbackModel, settings?.agents?.defaultAutonomy])

  function applyTemplate(template: BotTemplate) {
    setName(template.name)
    setRole(template.role)
    setDescription(template.description)
    setInstructions(template.instructions)
    setAvatar({ ...template.avatar })
    setAutonomy(template.autonomy)
    setHistoryMode(template.historyMode)
    setRoutines(
      template.routines.map((r) => ({
        localKey: crypto.randomUUID(),
        name: r.name,
        prompt: r.prompt,
        cron: r.cron,
        enabled: r.enabled,
      })),
    )
    toast.success(`Template "${template.name}" aplicado`)
  }

  function addRoutine() {
    setRoutines((current) => [
      ...current,
      {
        localKey: crypto.randomUUID(),
        name: `Rotina ${current.length + 1}`,
        prompt: '',
        cron: '0 9 * * 1-5',
        enabled: true,
      },
    ])
  }

  function updateRoutine(localKey: string, patch: Partial<DraftRoutine>) {
    setRoutines((current) =>
      current.map((item) => (item.localKey === localKey ? { ...item, ...patch } : item)),
    )
  }

  function removeRoutine(localKey: string) {
    setRoutines((current) => current.filter((item) => item.localKey !== localKey))
  }

  const effectiveSelection = selection ?? fallbackModel
  const invalidRoutines = routines.some(
    (r) => !r.name.trim() || !r.prompt.trim() || !isValidCron(r.cron),
  )
  const canSave = Boolean(name.trim() && effectiveSelection && !invalidRoutines && !saving)

  async function handleSave() {
    if (!effectiveSelection || !name.trim()) return
    setSaving(true)
    try {
      const saved = await window.tera.call('saveBot', {
        ...(bot ? { id: bot.id } : {}),
        projectId,
        name: name.trim(),
        role: role.trim(),
        description: description.trim(),
        instructions,
        avatar,
        provider: effectiveSelection.provider,
        model: effectiveSelection.model,
        ...(effectiveSelection.effort ? { effort: effectiveSelection.effort } : {}),
        autonomy,
        historyMode,
        enabled,
        routines: routines.map((r) => ({
          ...(r.id ? { id: r.id } : {}),
          name: r.name.trim(),
          prompt: r.prompt.trim(),
          cron: r.cron.trim(),
          enabled: r.enabled,
          ...(r.historyMode ? { historyMode: r.historyMode } : {}),
        })),
      })
      toast.success(bot ? 'Bot atualizado' : 'Bot criado')
      onSaved?.(saved)
      onOpenChange(false)
    } catch (error) {
      reportError(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 border-b px-6 py-4 pr-12">
          <DialogTitle>{bot ? `Editar ${bot.name}` : 'Criar novo bot'}</DialogTitle>
          <DialogDescription>
            Configure a identidade, o avatar animado, o provedor e as rotinas proativas (cron) deste
            bot no projeto.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as 'identity' | 'routines')}
          className="flex min-h-0 flex-1 flex-col gap-0 overflow-hidden"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b px-6 py-2.5">
            <TabsList className="h-8">
              <TabsTrigger value="identity" className="text-xs">
                Identidade & Avatar
              </TabsTrigger>
              <TabsTrigger value="routines" className="gap-1.5 text-xs">
                Rotinas (Cron)
                <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                  {routines.length}
                </Badge>
              </TabsTrigger>
            </TabsList>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground">Bot ativo</span>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <TabsContent value="identity" className="m-0 flex flex-col gap-5 p-6">
              {!bot ? (
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Sparkles className="size-3.5" />
                    Comece de um template (opcional)
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {BOT_TEMPLATES.map((tpl) => (
                      <Button
                        key={tpl.id}
                        type="button"
                        variant="outline"
                        className="h-auto w-full items-center justify-start gap-3 px-3 py-2.5 text-left"
                        onClick={() => applyTemplate(tpl)}
                      >
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-background">
                          <BloubAvatar
                            size={28}
                            shape={tpl.avatar.shape}
                            color={tpl.avatar.color}
                            expression={tpl.avatar.expression}
                            frozenAt={1}
                          />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-xs font-medium">{tpl.name}</span>
                          <span className="truncate text-[11px] font-normal text-muted-foreground">
                            {tpl.role}
                          </span>
                        </div>
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Avatar do bot</CardTitle>
                  <CardDescription className="text-xs">
                    Personalize forma, cor e expressão base. O avatar reage automaticamente ao
                    estado do bot.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="flex size-32 shrink-0 items-center justify-center self-center rounded-xl border bg-background sm:self-auto">
                    <BloubAvatar
                      size={96}
                      shape={avatar.shape}
                      color={avatar.color}
                      expression={avatar.expression}
                      state={enabled ? 'idle' : 'sleep'}
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-3.5">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium">Forma</span>
                      <div className="flex flex-wrap gap-1.5">
                        {SHAPES.map((s) => (
                          <Tooltip key={s.id}>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                size="icon-sm"
                                variant={avatar.shape === s.id ? 'secondary' : 'outline'}
                                aria-label={SHAPE_LABELS[s.id]}
                                onClick={() => setAvatar((prev) => ({ ...prev, shape: s.id }))}
                              >
                                <BloubAvatar
                                  size={22}
                                  shape={s.id}
                                  color={avatar.color}
                                  expression={avatar.expression}
                                  frozenAt={1}
                                />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>{SHAPE_LABELS[s.id]}</TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium">Cor</span>
                      <div className="flex flex-wrap gap-2">
                        {COLORS.map((c) => (
                          <Tooltip key={c.id}>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={COLOR_LABELS[c.id]}
                                onClick={() => setAvatar((prev) => ({ ...prev, color: c.id }))}
                                className={cn(
                                  'size-6 rounded-full border transition-transform hover:scale-110',
                                  avatar.color === c.id
                                    ? 'ring-2 ring-ring ring-offset-2 ring-offset-background'
                                    : 'border-border',
                                )}
                                style={{ backgroundColor: c.id === 'encre' ? '#27272a' : c.hex }}
                              />
                            </TooltipTrigger>
                            <TooltipContent>{COLOR_LABELS[c.id]}</TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    </div>

                    <Field>
                      <FieldLabel>Expressão base</FieldLabel>
                      <Select
                        value={avatar.expression}
                        onValueChange={(expression) =>
                          setAvatar((prev) => ({ ...prev, expression }))
                        }
                      >
                        <SelectTrigger className="w-56">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {EXPRESSIONS.map((exp) => (
                              <SelectItem key={exp.id} value={exp.id}>
                                {EXPRESSION_LABELS[exp.id]}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                </CardContent>
              </Card>

              <FieldGroup>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="bot-name">Nome do bot</FieldLabel>
                    <Input
                      id="bot-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex.: Revisor de Código"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="bot-role">Papel / função</FieldLabel>
                    <Input
                      id="bot-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      placeholder="Ex.: Qualidade, QA, Documentação"
                    />
                  </Field>
                </div>

                <Field>
                  <FieldLabel htmlFor="bot-description">Descrição curta</FieldLabel>
                  <Input
                    id="bot-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="O que este bot faz neste projeto?"
                  />
                </Field>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel>Provedor e modelo</FieldLabel>
                    <ModelSelector
                      providers={visibleProviders}
                      value={effectiveSelection}
                      onChange={setSelection}
                      className="w-full"
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Autonomia</FieldLabel>
                    <PermissionSelector
                      value={autonomy}
                      onChange={setAutonomy}
                      className="w-full"
                    />
                  </Field>
                  <Field>
                    <FieldLabel>Histórico padrão</FieldLabel>
                    <Select
                      value={historyMode}
                      onValueChange={(v) => setHistoryMode(v as BotHistoryMode)}
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="isolated">Nova execução a cada disparo</SelectItem>
                          <SelectItem value="continuous">Mesma conversa contínua</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <Field>
                  <FieldLabel htmlFor="bot-instructions">
                    Instruções do bot (contexto complementar)
                  </FieldLabel>
                  <Textarea
                    id="bot-instructions"
                    rows={5}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Descreva regras, foco de análise, limites e estilo de resposta deste bot..."
                  />
                  <FieldDescription>
                    Complementa o harness nativo do provedor sem sobrescrever configurações globais
                    nem gravar arquivos no projeto.
                  </FieldDescription>
                </Field>
              </FieldGroup>
            </TabsContent>

            <TabsContent value="routines" className="m-0 flex flex-col gap-4 p-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium">Rotinas agendadas (Cron)</h3>
                  <p className="text-xs text-muted-foreground">
                    Disparam automaticamente enquanto o Tera estiver aberto, sem sobrepor execuções
                    do mesmo bot.
                  </p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addRoutine}>
                  <Plus data-icon="inline-start" />
                  Adicionar rotina
                </Button>
              </div>

              {routines.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
                    <p className="text-sm font-medium">Nenhuma rotina configurada</p>
                    <p className="max-w-md text-xs text-muted-foreground">
                      Você pode salvar o bot apenas para uso sob demanda ou adicionar rotinas
                      proativas com agendamento cron.
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={addRoutine}>
                      <Plus data-icon="inline-start" />
                      Criar primeira rotina
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="flex flex-col gap-4">
                  {routines.map((routine, index) => (
                    <Card key={routine.localKey}>
                      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
                        <CardTitle className="text-sm">
                          {routine.name.trim() || `Rotina ${index + 1}`}
                        </CardTitle>
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={routine.enabled}
                            onCheckedChange={(checked) =>
                              updateRoutine(routine.localKey, { enabled: checked })
                            }
                          />
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            aria-label="Remover rotina"
                            onClick={() => removeRoutine(routine.localKey)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field>
                            <FieldLabel>Nome da rotina</FieldLabel>
                            <Input
                              value={routine.name}
                              onChange={(e) =>
                                updateRoutine(routine.localKey, { name: e.target.value })
                              }
                              placeholder="Ex.: Revisão diária"
                            />
                          </Field>
                          <Field>
                            <FieldLabel>Histórico desta rotina</FieldLabel>
                            <Select
                              value={routine.historyMode ?? 'inherit'}
                              onValueChange={(v) =>
                                updateRoutine(routine.localKey, {
                                  historyMode:
                                    v === 'inherit' ? undefined : (v as BotHistoryMode),
                                })
                              }
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  <SelectItem value="inherit">Herdar padrão do bot</SelectItem>
                                  <SelectItem value="isolated">Nova execução isolada</SelectItem>
                                  <SelectItem value="continuous">Mesma conversa contínua</SelectItem>
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </Field>
                        </div>

                        <Field>
                          <FieldLabel>Prompt da rotina</FieldLabel>
                          <Textarea
                            rows={3}
                            value={routine.prompt}
                            onChange={(e) =>
                              updateRoutine(routine.localKey, { prompt: e.target.value })
                            }
                            placeholder="O que o bot deve executar quando esta rotina disparar?"
                          />
                        </Field>

                        <BotScheduleEditor
                          value={routine.cron}
                          onChange={(cron) => updateRoutine(routine.localKey, { cron })}
                        />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>
          </div>
        </Tabs>

        <DialogFooter className="mx-0 mb-0 shrink-0 px-6 py-3">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" disabled={!canSave} onClick={() => void handleSave()}>
            {saving ? <Spinner data-icon="inline-start" /> : null}
            {bot ? 'Salvar alterações' : 'Criar bot'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CloneBotDialog({
  open,
  onOpenChange,
  bot,
  projects,
  onCloned,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  bot: Bot | null
  projects: Project[]
  onCloned?: (cloned: Bot) => void
}) {
  const [targetProjectId, setTargetProjectId] = useState('')
  const [name, setName] = useState('')
  const [cloning, setCloning] = useState(false)

  useEffect(() => {
    if (!open || !bot) return
    setTargetProjectId(bot.projectId)
    setName(`${bot.name} (cópia)`)
  }, [open, bot])

  async function handleClone() {
    if (!bot || !targetProjectId) return
    setCloning(true)
    try {
      const cloned = await window.tera.call('cloneBot', {
        botId: bot.id,
        targetProjectId,
        name: name.trim() || undefined,
      })
      toast.success(`Bot clonado como "${cloned.name}"`)
      onCloned?.(cloned)
      onOpenChange(false)
    } catch (error) {
      reportError(error)
    } finally {
      setCloning(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Clonar bot</DialogTitle>
          <DialogDescription>
            Copie o avatar, instruções, memória e rotinas de {bot?.name} para outro projeto (ou o
            mesmo).
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="clone-bot-name">Nome da cópia</FieldLabel>
            <Input
              id="clone-bot-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>Projeto de destino</FieldLabel>
            <Select value={targetProjectId} onValueChange={setTargetProjectId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Selecione um projeto" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!targetProjectId || !name.trim() || cloning}
            onClick={() => void handleClone()}
          >
            {cloning ? <Spinner data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            Clonar bot
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
