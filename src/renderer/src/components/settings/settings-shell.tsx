import { useEffect, useMemo, useState, type ComponentType } from 'react'
import {
  Bell,
  Code2,
  Cpu,
  Database,
  GitFork,
  Mic,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import { reportError } from '../common'
import {
  SETTINGS_TABS,
  filterSettingsTabs,
  normalizeSettings,
  type SettingsTabId,
} from '../../../../shared/settings'
import type { ProviderInfo, Settings as SettingsType } from '../../../../shared/types'
import { GeneralTab } from './tabs/general-tab'
import { ProvidersTab } from './tabs/providers-tab'
import { AgentsTab } from './tabs/agents-tab'
import { EditorTab } from './tabs/editor-tab'
import { TerminalTab } from './tabs/terminal-tab'
import { SpeechTab } from './tabs/speech-tab'
import { NotificationsTab } from './tabs/notifications-tab'
import { PlaceholderTab } from './tabs/placeholder-tab'

const TAB_ICONS: Record<SettingsTabId, ComponentType<{ className?: string }>> = {
  general: SlidersHorizontal,
  providers: Cpu,
  agents: ShieldCheck,
  editor: Code2,
  terminal: Terminal,
  speech: Mic,
  git: GitFork,
  notifications: Bell,
  data: Database,
}

const PLACEHOLDER_ITEMS: Record<
  Exclude<
    SettingsTabId,
    'general' | 'providers' | 'agents' | 'editor' | 'terminal' | 'speech' | 'notifications'
  >,
  { phaseLabel: string; items: readonly string[] }
> = {
  git: {
    phaseLabel: 'Fase 4',
    items: [
      'Diagnóstico e caminhos opcionais de git e gh (GitHub CLI)',
      'Status da conta autenticada no gh',
      'Branch base padrão e criação de pull requests em rascunho por padrão',
      'Confirmação antes de push/exclusão de branch e atualização ao focar o app',
    ],
  },
  data: {
    phaseLabel: 'Fase 5',
    items: [
      'Uso de espaço em disco (SQLite, anexos e cache do whisper.cpp)',
      'Abrir pasta de dados, limpar cache/anexos órfãos e exportar backup do SQLite',
      'Versão do Tera, visualização de licenças e cópia de relatório de diagnóstico sanitizado',
    ],
  },
}

export function SettingsShell({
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
  const [activeTab, setActiveTab] = useState<SettingsTabId>('providers')
  const [search, setSearch] = useState('')
  const [values, setValues] = useState<SettingsType>(() => normalizeSettings(settings))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    setValues(normalizeSettings(settings))
  }, [settings])

  const filteredTabs = useMemo(() => filterSettingsTabs(search), [search])

  useEffect(() => {
    if (filteredTabs.length > 0 && !filteredTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(filteredTabs[0].id)
    }
  }, [filteredTabs, activeTab])

  async function save(nextValues: SettingsType = values) {
    setSaving(true)
    try {
      await window.tera.call('settings', nextValues)
      refresh()
    } catch (error) {
      reportError(error)
    } finally {
      setSaving(false)
    }
  }

  const currentTabMeta =
    SETTINGS_TABS.find((tab) => tab.id === activeTab) ?? SETTINGS_TABS[0]

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      <aside
        aria-label="Categorias de configurações"
        className="flex w-64 shrink-0 flex-col border-r bg-muted/20"
      >
        <div className="border-b p-3">
          <InputGroup>
            <InputGroupAddon align="inline-start">
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar configurações…"
              aria-label="Buscar configurações"
            />
            {search ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Limpar busca"
                  onClick={() => setSearch('')}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <nav aria-label="Abas de configurações" className="flex flex-col gap-1 p-2">
            {filteredTabs.map((tab) => {
              const Icon = TAB_ICONS[tab.id]
              const isActive = tab.id === activeTab
              return (
                <Button
                  key={tab.id}
                  type="button"
                  variant={isActive ? 'secondary' : 'ghost'}
                  className={cn(
                    'h-9 w-full justify-start gap-2.5 px-2.5 text-sm font-normal',
                    isActive && 'font-medium',
                  )}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon data-icon="inline-start" />
                  <span className="truncate">{tab.label}</span>
                </Button>
              )
            })}
            {filteredTabs.length === 0 ? (
              <p className="px-2.5 py-6 text-center text-xs text-muted-foreground">
                Nenhuma categoria encontrada para “{search}”.
              </p>
            ) : null}
          </nav>
        </ScrollArea>
      </aside>
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-8">
          {filteredTabs.length === 0 ? (
            <Empty className="border bg-muted/20 py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Search />
                </EmptyMedia>
                <EmptyTitle>Nenhuma configuração encontrada</EmptyTitle>
                <EmptyDescription>
                  Tente outro termo como “provedores”, “editor”, “terminal”, “voz” ou “atalhos”.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" size="sm" onClick={() => setSearch('')}>
                  Limpar busca
                </Button>
              </EmptyContent>
            </Empty>
          ) : activeTab === 'general' ? (
            <GeneralTab values={values} setValues={setValues} saving={saving} save={save} />
          ) : activeTab === 'providers' ? (
            <ProvidersTab
              values={values}
              setValues={setValues}
              providers={providers}
              refresh={refresh}
              checking={checking}
              saving={saving}
              save={save}
            />
          ) : activeTab === 'agents' ? (
            <AgentsTab values={values} setValues={setValues} saving={saving} save={save} />
          ) : activeTab === 'editor' ? (
            <EditorTab values={values} setValues={setValues} saving={saving} save={save} />
          ) : activeTab === 'terminal' ? (
            <TerminalTab values={values} setValues={setValues} saving={saving} save={save} />
          ) : activeTab === 'speech' ? (
            <SpeechTab values={values} setValues={setValues} saving={saving} save={save} />
          ) : activeTab === 'notifications' ? (
            <NotificationsTab values={values} setValues={setValues} saving={saving} save={save} />
          ) : (
            <PlaceholderTab
              title={currentTabMeta.label}
              description={currentTabMeta.description}
              phaseLabel={PLACEHOLDER_ITEMS[activeTab].phaseLabel}
              items={PLACEHOLDER_ITEMS[activeTab].items}
              icon={TAB_ICONS[activeTab]}
            />
          )}
        </div>
      </ScrollArea>
    </div>
  )
}
