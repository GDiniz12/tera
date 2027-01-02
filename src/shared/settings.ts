import {
  ALL_PROVIDERS,
  type AgentSettings,
  type EditorSettings,
  type GeneralSettings,
  type GitSettings,
  type NotificationSettings,
  type Provider,
  type ProviderSettings,
  type Settings,
  type ShortcutAction,
  type SpeechModelProfile,
  type SpeechSettings,
  type TerminalSettings,
} from './types'

export type SettingsTabId =
  | 'general'
  | 'providers'
  | 'agents'
  | 'editor'
  | 'terminal'
  | 'speech'
  | 'git'
  | 'notifications'
  | 'data'

export interface SettingsTabMeta {
  id: SettingsTabId
  label: string
  description: string
  keywords: string[]
}

export const SETTINGS_TABS: readonly SettingsTabMeta[] = [
  {
    id: 'general',
    label: 'Geral',
    description: 'Status do computador na barra lateral, sessão, confirmação ao fechar e interface.',
    keywords: [
      'geral',
      'sistema',
      'computador',
      'cpu',
      'ram',
      'memória',
      'disco',
      'desempenho',
      'status',
      'sessão',
      'restaurar',
      'abas',
      'fechar',
      'confirmação',
      'escala',
      'densidade',
      'arquivos',
      'interface',
    ],
  },
  {
    id: 'providers',
    label: 'Provedores de IA',
    description: 'CLIs, aplicativos integrados, modelos locais, chave de API e indicadores de cota.',
    keywords: [
      'provedores',
      'ia',
      'codex',
      'antigravity',
      'claude',
      'opencode',
      'ollama',
      'lm studio',
      'local',
      'cli',
      'cota',
      'quota',
      'api key',
      'modelo padrão',
      'esforço',
    ],
  },
  {
    id: 'agents',
    label: 'Agentes e Permissões',
    description: 'Autonomia padrão, comandos permitidos, bloqueados e instruções globais.',
    keywords: [
      'agentes',
      'permissões',
      'autonomia',
      'acesso completo',
      'aprovação',
      'comandos',
      'bloqueados',
      'permitidos',
      'instruções',
      'segurança',
    ],
  },
  {
    id: 'editor',
    label: 'Editor',
    description: 'Fonte, tabulação, quebra de linha, minimapa, salvamento automático e explorador.',
    keywords: [
      'editor',
      'monaco',
      'fonte',
      'tamanho',
      'tab',
      'espaços',
      'word wrap',
      'quebra de linha',
      'minimapa',
      'auto save',
      'salvar',
      'explorador',
      'ignorados',
    ],
  },
  {
    id: 'terminal',
    label: 'Terminal',
    description: 'Shell padrão, tipografia, cursor, histórico e comportamento de cópia.',
    keywords: [
      'terminal',
      'shell',
      'powershell',
      'cmd',
      'bash',
      'fonte',
      'cursor',
      'scrollback',
      'copiar',
      'ctrl+c',
      'ctrl+v',
    ],
  },
  {
    id: 'speech',
    label: 'Voz e Ditado',
    description: 'Modelo whisper.cpp, microfone, idioma, cache local e glossário técnico.',
    keywords: [
      'voz',
      'ditado',
      'microfone',
      'whisper',
      'ggml',
      'áudio',
      'transcrição',
      'idioma',
      'cache',
      'glossário',
    ],
  },
  {
    id: 'git',
    label: 'Git e GitHub',
    description: 'Caminhos de git e gh, conta autenticada, pull requests e confirmações.',
    keywords: [
      'git',
      'github',
      'gh',
      'branch',
      'pull request',
      'pr',
      'rascunho',
      'draft',
      'push',
      'excluir',
    ],
  },
  {
    id: 'notifications',
    label: 'Notificações e Atalhos',
    description: 'Alertas no app, notificações do Windows, som e atalhos de teclado.',
    keywords: [
      'notificações',
      'alertas',
      'toast',
      'windows',
      'som',
      'atalhos',
      'teclado',
      'shortcuts',
      'keybindings',
    ],
  },
  {
    id: 'data',
    label: 'Dados e Sobre',
    description: 'Armazenamento local, limpeza de cache, backup do SQLite, licenças e diagnóstico.',
    keywords: [
      'dados',
      'armazenamento',
      'sqlite',
      'backup',
      'exportar',
      'cache',
      'anexos',
      'sobre',
      'versão',
      'licenças',
      'diagnóstico',
    ],
  },
] as const

export const DEFAULT_SHORTCUTS: Record<ShortcutAction, string> = {
  toggleTerminal: 'Ctrl+`',
  saveFile: 'Ctrl+S',
  newConversation: 'Ctrl+N',
  toggleDictation: 'Ctrl+Shift+M',
  openSettings: 'Ctrl+,',
  closeTab: 'Ctrl+W',
  nextTab: 'Ctrl+Tab',
  prevTab: 'Ctrl+Shift+Tab',
}

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  restoreSession: true,
  confirmOnClose: true,
  uiScale: 'default',
  fileOpenBehavior: 'currentTab',
  showSystemStatus: true,
}

export const DEFAULT_PROVIDER_SETTINGS: ProviderSettings = {
  defaultProvider: '',
  defaultModel: '',
  defaultEffort: '',
  hiddenProviders: [],
  showQuotaIndicators: true,
  quotaRefreshSeconds: 60,
  autoStartLocalServer: true,
  localTimeoutMs: 120_000,
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  defaultAutonomy: 'approve',
  globalAllowedCommands: [],
  globalBlockedCommands: [],
  globalInstructions: '',
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  fontSize: 13,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  lineHeight: 21,
  fontLigatures: false,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: 'on',
  minimap: false,
  lineNumbers: 'on',
  renderLineHighlight: 'line',
  autoSave: 'off',
  autoSaveDelayMs: 1000,
  ignoredPatterns: ['node_modules', '.local', 'dist', 'out'],
}

export const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  defaultProfileId: '',
  fontSize: 13,
  fontFamily: 'ui-monospace, "Cascadia Code", "Fira Code", Consolas, "Courier New", monospace',
  lineHeight: 1.35,
  cursorStyle: 'bar',
  cursorBlink: true,
  scrollback: 5000,
  copyOnSelection: false,
  ctrlCBehavior: 'smart',
}

export const DEFAULT_SPEECH_SETTINGS: SpeechSettings = {
  model: 'turbo',
  deviceId: '',
  language: 'pt-BR',
  insertMode: 'insert',
  autoSubmit: false,
  customPrompt: '',
}

export const DEFAULT_GIT_SETTINGS: GitSettings = {
  gitPath: '',
  ghPath: '',
  defaultPrBaseBranch: '',
  createPrAsDraft: true,
  confirmBeforePush: true,
  confirmBeforeDeleteBranch: true,
  autoRefreshOnFocus: true,
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  inAppToasts: true,
  nativeNotifications: true,
  soundEnabled: false,
  onlyWhenUnfocused: true,
  events: {
    waiting: true,
    completed: true,
    failed: true,
  },
}

export const DEFAULT_SETTINGS: Settings = {
  codexPath: '',
  antigravityPath: '',
  opencodePath: '',
  claudePath: '',
  localBaseUrl: '',
  speechModel: 'turbo',
  general: DEFAULT_GENERAL_SETTINGS,
  providers: DEFAULT_PROVIDER_SETTINGS,
  agents: DEFAULT_AGENT_SETTINGS,
  editor: DEFAULT_EDITOR_SETTINGS,
  terminal: DEFAULT_TERMINAL_SETTINGS,
  speech: DEFAULT_SPEECH_SETTINGS,
  git: DEFAULT_GIT_SETTINGS,
  notifications: DEFAULT_NOTIFICATION_SETTINGS,
  shortcuts: {},
}

export type SettingsPatch = Partial<Omit<Settings, 'general' | 'providers' | 'agents' | 'editor' | 'terminal' | 'speech' | 'git' | 'notifications' | 'shortcuts'>> & {
  general?: Partial<GeneralSettings>
  providers?: Partial<ProviderSettings>
  agents?: Partial<AgentSettings>
  editor?: Partial<EditorSettings>
  terminal?: Partial<TerminalSettings>
  speech?: Partial<SpeechSettings>
  git?: Partial<GitSettings>
  notifications?: Partial<Omit<NotificationSettings, 'events'>> & {
    events?: Partial<NotificationSettings['events']>
  }
  shortcuts?: Partial<Record<ShortcutAction, string>>
}

const VALID_PROVIDERS = new Set<string>(ALL_PROVIDERS)
const VALID_SHORTCUT_ACTIONS = new Set<string>(Object.keys(DEFAULT_SHORTCUTS))

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value * 100) / 100))
}

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function uniqueStringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback]
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

function resolveSpeechModel(raw: SettingsPatch): SpeechModelProfile {
  if (raw.speech?.model === 'small' || raw.speech?.model === 'turbo') {
    return raw.speech.model
  }
  if (raw.speechModel === 'small' || raw.speechModel === 'turbo') {
    return raw.speechModel
  }
  return DEFAULT_SPEECH_SETTINGS.model
}

export function normalizeSettings(input?: SettingsPatch | null): Settings {
  const raw = input ?? {}
  const speechModel = resolveSpeechModel(raw)

  const rawProviders = raw.providers ?? {}
  const defaultProvider: Provider | '' =
    typeof rawProviders.defaultProvider === 'string' && VALID_PROVIDERS.has(rawProviders.defaultProvider)
      ? (rawProviders.defaultProvider as Provider)
      : ''
  const hiddenProviders = Array.isArray(rawProviders.hiddenProviders)
    ? Array.from(
        new Set(
          rawProviders.hiddenProviders.filter(
            (item): item is Provider => typeof item === 'string' && VALID_PROVIDERS.has(item),
          ),
        ),
      )
    : []

  const rawGeneral = raw.general ?? {}
  const uiScale =
    rawGeneral.uiScale === 'compact' ||
    rawGeneral.uiScale === 'default' ||
    rawGeneral.uiScale === 'comfortable'
      ? rawGeneral.uiScale
      : DEFAULT_GENERAL_SETTINGS.uiScale
  const fileOpenBehavior =
    rawGeneral.fileOpenBehavior === 'currentTab' || rawGeneral.fileOpenBehavior === 'newTab'
      ? rawGeneral.fileOpenBehavior
      : DEFAULT_GENERAL_SETTINGS.fileOpenBehavior

  const rawAgents = raw.agents ?? {}
  const defaultAutonomy =
    rawAgents.defaultAutonomy === 'autonomous' ? 'autonomous' : DEFAULT_AGENT_SETTINGS.defaultAutonomy

  const rawEditor = raw.editor ?? {}
  const tabSize =
    rawEditor.tabSize === 2 || rawEditor.tabSize === 4 || rawEditor.tabSize === 8
      ? rawEditor.tabSize
      : DEFAULT_EDITOR_SETTINGS.tabSize
  const wordWrap = rawEditor.wordWrap === 'off' ? 'off' : 'on'
  const lineNumbers =
    rawEditor.lineNumbers === 'on' ||
    rawEditor.lineNumbers === 'relative' ||
    rawEditor.lineNumbers === 'off'
      ? rawEditor.lineNumbers
      : DEFAULT_EDITOR_SETTINGS.lineNumbers
  const renderLineHighlight =
    rawEditor.renderLineHighlight === 'line' ||
    rawEditor.renderLineHighlight === 'all' ||
    rawEditor.renderLineHighlight === 'gutter' ||
    rawEditor.renderLineHighlight === 'none'
      ? rawEditor.renderLineHighlight
      : DEFAULT_EDITOR_SETTINGS.renderLineHighlight
  const autoSave =
    rawEditor.autoSave === 'off' ||
    rawEditor.autoSave === 'afterDelay' ||
    rawEditor.autoSave === 'onFocusChange'
      ? rawEditor.autoSave
      : DEFAULT_EDITOR_SETTINGS.autoSave

  const rawTerminal = raw.terminal ?? {}
  const cursorStyle =
    rawTerminal.cursorStyle === 'bar' ||
    rawTerminal.cursorStyle === 'block' ||
    rawTerminal.cursorStyle === 'underline'
      ? rawTerminal.cursorStyle
      : DEFAULT_TERMINAL_SETTINGS.cursorStyle
  const ctrlCBehavior =
    rawTerminal.ctrlCBehavior === 'sigint' ? 'sigint' : DEFAULT_TERMINAL_SETTINGS.ctrlCBehavior

  const rawSpeech = raw.speech ?? {}
  const speechLanguage =
    rawSpeech.language === 'pt-BR' || rawSpeech.language === 'en' || rawSpeech.language === 'auto'
      ? rawSpeech.language
      : DEFAULT_SPEECH_SETTINGS.language
  const insertMode =
    rawSpeech.insertMode === 'replace' ? 'replace' : DEFAULT_SPEECH_SETTINGS.insertMode

  const rawGit = raw.git ?? {}
  const rawNotifications = raw.notifications ?? {}
  const rawEvents = rawNotifications.events ?? {}

  const shortcuts: Partial<Record<ShortcutAction, string>> = {}
  if (raw.shortcuts && typeof raw.shortcuts === 'object') {
    for (const [key, binding] of Object.entries(raw.shortcuts)) {
      if (!VALID_SHORTCUT_ACTIONS.has(key) || typeof binding !== 'string') continue
      const trimmed = binding.trim()
      if (trimmed) {
        shortcuts[key as ShortcutAction] = trimmed
      }
    }
  }

  return {
    codexPath: stringValue(raw.codexPath),
    antigravityPath: stringValue(raw.antigravityPath),
    opencodePath: stringValue(raw.opencodePath),
    claudePath: stringValue(raw.claudePath),
    localBaseUrl: stringValue(raw.localBaseUrl),
    speechModel,
    general: {
      restoreSession: booleanValue(rawGeneral.restoreSession, DEFAULT_GENERAL_SETTINGS.restoreSession),
      confirmOnClose: booleanValue(rawGeneral.confirmOnClose, DEFAULT_GENERAL_SETTINGS.confirmOnClose),
      uiScale,
      fileOpenBehavior,
      showSystemStatus: booleanValue(
        rawGeneral.showSystemStatus,
        DEFAULT_GENERAL_SETTINGS.showSystemStatus,
      ),
    },
    providers: {
      defaultProvider,
      defaultModel: stringValue(rawProviders.defaultModel),
      defaultEffort: stringValue(rawProviders.defaultEffort),
      hiddenProviders,
      showQuotaIndicators: booleanValue(
        rawProviders.showQuotaIndicators,
        DEFAULT_PROVIDER_SETTINGS.showQuotaIndicators,
      ),
      quotaRefreshSeconds: clampInt(
        rawProviders.quotaRefreshSeconds,
        15,
        600,
        DEFAULT_PROVIDER_SETTINGS.quotaRefreshSeconds,
      ),
      autoStartLocalServer: booleanValue(
        rawProviders.autoStartLocalServer,
        DEFAULT_PROVIDER_SETTINGS.autoStartLocalServer,
      ),
      localTimeoutMs: clampInt(
        rawProviders.localTimeoutMs,
        5_000,
        600_000,
        DEFAULT_PROVIDER_SETTINGS.localTimeoutMs,
      ),
    },
    agents: {
      defaultAutonomy,
      globalAllowedCommands: uniqueStringList(
        rawAgents.globalAllowedCommands,
        DEFAULT_AGENT_SETTINGS.globalAllowedCommands,
      ),
      globalBlockedCommands: uniqueStringList(
        rawAgents.globalBlockedCommands,
        DEFAULT_AGENT_SETTINGS.globalBlockedCommands,
      ),
      globalInstructions: stringValue(rawAgents.globalInstructions),
    },
    editor: {
      fontSize: clampInt(rawEditor.fontSize, 10, 24, DEFAULT_EDITOR_SETTINGS.fontSize),
      fontFamily: stringValue(rawEditor.fontFamily, DEFAULT_EDITOR_SETTINGS.fontFamily),
      lineHeight: clampInt(rawEditor.lineHeight, 14, 40, DEFAULT_EDITOR_SETTINGS.lineHeight),
      fontLigatures: booleanValue(rawEditor.fontLigatures, DEFAULT_EDITOR_SETTINGS.fontLigatures),
      tabSize,
      insertSpaces: booleanValue(rawEditor.insertSpaces, DEFAULT_EDITOR_SETTINGS.insertSpaces),
      wordWrap,
      minimap: booleanValue(rawEditor.minimap, DEFAULT_EDITOR_SETTINGS.minimap),
      lineNumbers,
      renderLineHighlight,
      autoSave,
      autoSaveDelayMs: clampInt(
        rawEditor.autoSaveDelayMs,
        300,
        10_000,
        DEFAULT_EDITOR_SETTINGS.autoSaveDelayMs,
      ),
      ignoredPatterns: uniqueStringList(
        rawEditor.ignoredPatterns,
        DEFAULT_EDITOR_SETTINGS.ignoredPatterns,
      ),
    },
    terminal: {
      defaultProfileId: stringValue(rawTerminal.defaultProfileId),
      fontSize: clampInt(rawTerminal.fontSize, 10, 24, DEFAULT_TERMINAL_SETTINGS.fontSize),
      fontFamily: stringValue(rawTerminal.fontFamily, DEFAULT_TERMINAL_SETTINGS.fontFamily),
      lineHeight: clampFloat(rawTerminal.lineHeight, 1, 2, DEFAULT_TERMINAL_SETTINGS.lineHeight),
      cursorStyle,
      cursorBlink: booleanValue(rawTerminal.cursorBlink, DEFAULT_TERMINAL_SETTINGS.cursorBlink),
      scrollback: clampInt(rawTerminal.scrollback, 500, 50_000, DEFAULT_TERMINAL_SETTINGS.scrollback),
      copyOnSelection: booleanValue(
        rawTerminal.copyOnSelection,
        DEFAULT_TERMINAL_SETTINGS.copyOnSelection,
      ),
      ctrlCBehavior,
    },
    speech: {
      model: speechModel,
      deviceId: stringValue(rawSpeech.deviceId),
      language: speechLanguage,
      insertMode,
      autoSubmit: booleanValue(rawSpeech.autoSubmit, DEFAULT_SPEECH_SETTINGS.autoSubmit),
      customPrompt: stringValue(rawSpeech.customPrompt),
    },
    git: {
      gitPath: stringValue(rawGit.gitPath),
      ghPath: stringValue(rawGit.ghPath),
      defaultPrBaseBranch: stringValue(rawGit.defaultPrBaseBranch),
      createPrAsDraft: booleanValue(rawGit.createPrAsDraft, DEFAULT_GIT_SETTINGS.createPrAsDraft),
      confirmBeforePush: booleanValue(
        rawGit.confirmBeforePush,
        DEFAULT_GIT_SETTINGS.confirmBeforePush,
      ),
      confirmBeforeDeleteBranch: booleanValue(
        rawGit.confirmBeforeDeleteBranch,
        DEFAULT_GIT_SETTINGS.confirmBeforeDeleteBranch,
      ),
      autoRefreshOnFocus: booleanValue(
        rawGit.autoRefreshOnFocus,
        DEFAULT_GIT_SETTINGS.autoRefreshOnFocus,
      ),
    },
    notifications: {
      inAppToasts: booleanValue(
        rawNotifications.inAppToasts,
        DEFAULT_NOTIFICATION_SETTINGS.inAppToasts,
      ),
      nativeNotifications: booleanValue(
        rawNotifications.nativeNotifications,
        DEFAULT_NOTIFICATION_SETTINGS.nativeNotifications,
      ),
      soundEnabled: booleanValue(
        rawNotifications.soundEnabled,
        DEFAULT_NOTIFICATION_SETTINGS.soundEnabled,
      ),
      onlyWhenUnfocused: booleanValue(
        rawNotifications.onlyWhenUnfocused,
        DEFAULT_NOTIFICATION_SETTINGS.onlyWhenUnfocused,
      ),
      events: {
        waiting: booleanValue(rawEvents.waiting, DEFAULT_NOTIFICATION_SETTINGS.events.waiting),
        completed: booleanValue(
          rawEvents.completed,
          DEFAULT_NOTIFICATION_SETTINGS.events.completed,
        ),
        failed: booleanValue(rawEvents.failed, DEFAULT_NOTIFICATION_SETTINGS.events.failed),
      },
    },
    shortcuts,
  }
}

export function filterSettingsTabs(query: string): SettingsTabMeta[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return [...SETTINGS_TABS]
  const terms = normalized.split(/\s+/).filter(Boolean)
  return SETTINGS_TABS.filter((tab) => {
    const haystack = [tab.label, tab.description, ...tab.keywords].join(' ').toLowerCase()
    return terms.every((term) => haystack.includes(term))
  })
}
