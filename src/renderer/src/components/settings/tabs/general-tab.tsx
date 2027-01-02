import { SlidersHorizontal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Switch } from '@/components/ui/switch'
import { DEFAULT_GENERAL_SETTINGS } from '../../../../../shared/settings'
import type { GeneralSettings, Settings as SettingsType } from '../../../../../shared/types'

const PLANNED_GENERAL_ITEMS = [
  'Restauração de abas e projetos abertos na última sessão',
  'Confirmação ao fechar com execuções ativas ou arquivos não salvos',
  'Escala/densidade da interface (compacta, padrão, confortável)',
  'Comportamento padrão ao abrir arquivos (mesma aba ou nova aba)',
] as const

export function GeneralTab({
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
  const general = values.general ?? DEFAULT_GENERAL_SETTINGS

  async function updateGeneral(patch: Partial<GeneralSettings>) {
    const next: SettingsType = {
      ...values,
      general: { ...general, ...patch },
    }
    setValues(next)
    await save(next)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Geral</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Status do computador na barra lateral, sessão, confirmação ao fechar e interface.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Barra lateral</CardTitle>
          <CardDescription>
            Controle quais indicadores de monitoramento aparecem no rodapé da barra lateral.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">
                Exibir status do computador na barra lateral
              </span>
              <span className="text-xs text-muted-foreground">
                Mostra o uso de CPU, RAM e discos locais acima dos limites das IAs, com atualização
                contínua ao passar o mouse.
              </span>
            </div>
            <Switch
              aria-label="Exibir status do computador na barra lateral"
              checked={general.showSystemStatus}
              disabled={saving}
              onCheckedChange={(checked) => void updateGeneral({ showSystemStatus: checked })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Controles planejados</CardTitle>
            <CardDescription>
              A estrutura de persistência e validação já está pronta; os demais controles desta aba
              serão conectados na fase 5.
            </CardDescription>
          </div>
          <Badge variant="outline">Fase 5</Badge>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Empty className="border bg-muted/20 py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SlidersHorizontal />
              </EmptyMedia>
              <EmptyTitle>Demais ajustes gerais</EmptyTitle>
              <EmptyDescription>
                Os ajustes abaixo serão disponibilizados nesta seção.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
          <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
            {PLANNED_GENERAL_ITEMS.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-muted-foreground/60" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}
