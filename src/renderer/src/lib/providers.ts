import { ALL_PROVIDERS, type Provider } from '../../../shared/types'

export const PROVIDER_ORDER: readonly Provider[] = ALL_PROVIDERS

export const PROVIDER_META: Record<
  Provider,
  {
    shortLabel: string
    title: string
    icon: string
    installable: boolean
  }
> = {
  antigravity: {
    shortLabel: 'Antigravity',
    title: 'Antigravity CLI',
    icon: './providers/antigravity.svg',
    installable: false,
  },
  codex: {
    shortLabel: 'Codex',
    title: 'ChatGPT / Codex',
    icon: './providers/openai.svg',
    installable: true,
  },
  claude: {
    shortLabel: 'Claude Code',
    title: 'Claude Code CLI',
    icon: './providers/claude.svg',
    installable: true,
  },
  opencode: {
    shortLabel: 'OpenCode',
    title: 'OpenCode',
    icon: './providers/opencode.svg',
    installable: true,
  },
  local: {
    shortLabel: 'Modelos locais',
    title: 'Modelos Locais (Ollama / OpenAI-compatible)',
    icon: './providers/local.svg',
    installable: false,
  },
}

export function providerLabel(provider: Provider): string {
  return PROVIDER_META[provider].shortLabel
}

export function providerTitle(provider: Provider): string {
  return PROVIDER_META[provider].title
}

export function providerIcon(provider: Provider): string {
  return PROVIDER_META[provider].icon
}
