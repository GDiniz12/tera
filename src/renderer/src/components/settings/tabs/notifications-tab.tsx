import { useState } from 'react'
import { Bell, Keyboard } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { reportError } from '../../common'
import { DEFAULT_NOTIFICATION_SETTINGS } from '../../../../../shared/settings'
import type { NotificationSettings, Settings as SettingsType } from '../../../../../shared/types'

export function NotificationsTab({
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
  const notifications = values.notifications ?? DEFAULT_NOTIFICATION_SETTINGS
  const [testing, setTesting] = useState(false)

  async function updateNotifications(
    patch: Partial<Omit<NotificationSettings, 'events'>> & {
      events?: Partial<NotificationSettings['events']>
    },
  ) {
    const next: SettingsType = {
      ...values,
      notifications: {
        ...notifications,
        ...patch,
        events: {
          ...notifications.events,
          ...(patch.events ?? {}),
        },
      },
    }
    setValues(next)
    await save(next)
  }

  async function handleTestNotification() {
    setTesting(true)
    try {
      const result = await window.tera.call('testNotification', undefined)
      if (result.delivered) {
        toast.success('Notificação de teste enviada ao Windows.')
      } else {
        toast.error(result.reason ?? 'Não foi possível enviar a notificação de teste.')
      }
    } catch (error) {
      reportError(error)
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Notificações e Atalhos</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Alertas no app, notificações nativas do Windows, som e atalhos de teclado.
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Canais e comportamento</CardTitle>
            <CardDescription>
              Escolha como o Tera avisa sobre atualizações em conversas em segundo plano.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testing || saving}
            onClick={() => void handleTestNotification()}
          >
            <Bell data-icon="inline-start" />
            {testing ? 'Enviando…' : 'Testar notificação'}
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Notificações nativas do Windows</span>
              <span className="text-xs text-muted-foreground">
                Exibe alertas no Centro de Ações do Windows e abre a conversa ao clicar.
              </span>
            </div>
            <Switch
              aria-label="Notificações nativas do Windows"
              checked={notifications.nativeNotifications}
              disabled={saving}
              onCheckedChange={(checked) =>
                void updateNotifications({ nativeNotifications: checked })
              }
            />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Toasts internos no app</span>
              <span className="text-xs text-muted-foreground">
                Mostra avisos discretos dentro do Tera quando o app estiver em foco, mas você
                estiver em outra aba ou conversa.
              </span>
            </div>
            <Switch
              aria-label="Toasts internos no app"
              checked={notifications.inAppToasts}
              disabled={saving}
              onCheckedChange={(checked) => void updateNotifications({ inAppToasts: checked })}
            />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Som nas notificações do Windows</span>
              <span className="text-xs text-muted-foreground">
                Reproduz o som padrão do sistema ao emitir uma notificação nativa.
              </span>
            </div>
            <Switch
              aria-label="Som nas notificações do Windows"
              checked={notifications.soundEnabled}
              disabled={saving || !notifications.nativeNotifications}
              onCheckedChange={(checked) => void updateNotifications({ soundEnabled: checked })}
            />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">
                Notificações do Windows somente fora de foco
              </span>
              <span className="text-xs text-muted-foreground">
                Envia notificações nativas apenas quando a janela do Tera não estiver em foco. Se
                desativado, também notifica conversas em segundo plano com o app aberto.
              </span>
            </div>
            <Switch
              aria-label="Notificações do Windows somente fora de foco"
              checked={notifications.onlyWhenUnfocused}
              disabled={saving || !notifications.nativeNotifications}
              onCheckedChange={(checked) =>
                void updateNotifications({ onlyWhenUnfocused: checked })
              }
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Eventos</CardTitle>
          <CardDescription>
            Defina quais mudanças de estado das conversas devem gerar notificação.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Conversa concluída</span>
              <span className="text-xs text-muted-foreground">
                Avisa quando o agente termina a resposta (ou conclui toda a fila de prompts ativa).
              </span>
            </div>
            <Switch
              aria-label="Conversa concluída"
              checked={notifications.events.completed}
              disabled={saving}
              onCheckedChange={(checked) =>
                void updateNotifications({ events: { completed: checked } })
              }
            />
          </div>

          <Separator />

          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Aprovação ou pergunta pendente</span>
              <span className="text-xs text-muted-foreground">
                Avisa quando o agente precisa da sua aprovação para executar uma ação ou aguarda
                resposta a uma pergunta.
              </span>
            </div>
            <Switch
              aria-label="Aprovação ou pergunta pendente"
              checked={notifications.events.waiting}
              disabled={saving}
              onCheckedChange={(checked) =>
                void updateNotifications({ events: { waiting: checked } })
              }
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Atalhos de teclado</CardTitle>
            <CardDescription>
              Personalização de atalhos globais e detecção de conflitos.
            </CardDescription>
          </div>
          <Badge variant="outline">Fase 5</Badge>
        </CardHeader>
        <CardContent>
          <Empty className="border bg-muted/20 py-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Keyboard />
              </EmptyMedia>
              <EmptyTitle>Mapa de atalhos em breve</EmptyTitle>
              <EmptyDescription>
                A visualização e remapeamento customizável de atalhos de teclado serão adicionados
                em uma etapa futura.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </CardContent>
      </Card>
    </div>
  )
}
