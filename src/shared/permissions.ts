import type { Autonomy } from './types'

const SHELL_OPERATOR_RE = /&&|\|\||[;|`<>]|\$\(|\r|\n/

const SUBCOMMAND_RUNNERS = new Set([
  'pnpm',
  'npm',
  'yarn',
  'bun',
  'npx',
  'git',
  'cargo',
  'go',
  'dotnet',
  'docker',
  'kubectl',
  'uv',
  'poetry',
  'pip',
  'gh',
  'corepack',
])

const SAFE_PREFIX_EXECUTABLES = new Set([
  'vitest',
  'jest',
  'pytest',
  'eslint',
  'prettier',
  'tsc',
  'tsx',
  'rg',
  'findstr',
])

export interface PermissionLevelMeta {
  value: Autonomy
  label: string
  description: string
}

export const PERMISSION_LEVELS: readonly PermissionLevelMeta[] = [
  {
    value: 'approve',
    label: 'Pedir permissão',
    description: 'Pede autorização antes de editar arquivos ou executar comandos.',
  },
  {
    value: 'autonomous',
    label: 'Acesso completo',
    description: 'Edita arquivos e executa comandos na workspace sem pedir permissão.',
  },
] as const

export function permissionLevelMeta(autonomy: Autonomy): PermissionLevelMeta {
  return PERMISSION_LEVELS.find((item) => item.value === autonomy) ?? PERMISSION_LEVELS[0]
}

export function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, ' ')
}

export function hasShellOperators(command: string): boolean {
  return SHELL_OPERATOR_RE.test(command)
}

function tokenizeSimpleCommand(command: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current) tokens.push(current)
  return tokens
}

function executableBase(token: string): string {
  const base = token.split(/[\\/]/).pop() ?? token
  return base.toLowerCase().replace(/\.(exe|cmd|bat|ps1|sh)$/i, '')
}

/**
 * Extracts a safe, predictable command pattern to remember when the user chooses
 * "Sempre permitir este comando".
 *
 * - Commands containing shell chaining/redirection operators are never broadened:
 *   they match only the exact normalized command.
 * - Known subcommand runners (e.g. `pnpm test`, `npm run build`, `git status`)
 *   produce a concise subcommand prefix so related invocations don't prompt again.
 * - Other commands match the exact normalized command to avoid over-broad wildcards.
 */
export function extractCommandPattern(command: string): string | null {
  const normalized = normalizeCommand(command)
  if (!normalized) return null
  if (hasShellOperators(normalized)) return normalized

  const tokens = tokenizeSimpleCommand(normalized)
  if (tokens.length === 0) return null

  const first = tokens[0]
  const base = executableBase(first)

  if (SUBCOMMAND_RUNNERS.has(base) && tokens.length >= 2 && !tokens[1].startsWith('-')) {
    if (
      (base === 'npm' || base === 'pnpm' || base === 'yarn' || base === 'bun') &&
      tokens[1] === 'run' &&
      tokens.length >= 3 &&
      !tokens[2].startsWith('-')
    ) {
      return `${first} ${tokens[1]} ${tokens[2]}`
    }
    return `${first} ${tokens[1]}`
  }

  if (SAFE_PREFIX_EXECUTABLES.has(base)) {
    return first
  }

  return normalized
}

export function matchesAllowedCommand(command: string, patterns: readonly string[]): string | null {
  const normalizedCommand = normalizeCommand(command)
  if (!normalizedCommand || patterns.length === 0) return null
  const chained = hasShellOperators(normalizedCommand)

  for (const rawPattern of patterns) {
    const pattern = normalizeCommand(rawPattern)
    if (!pattern) continue
    if (normalizedCommand === pattern) return rawPattern
    if (!chained && !hasShellOperators(pattern) && normalizedCommand.startsWith(`${pattern} `)) {
      return rawPattern
    }
  }
  return null
}

export type CommandPermissionDecision =
  | { decision: 'allow_autonomous' }
  | { decision: 'allow_remembered'; matchedAllowed: string }
  | { decision: 'require_approval'; matchedBlocked?: string }

/**
 * Evaluates whether a command can run automatically or requires explicit user approval.
 * Blocked rules always take precedence over both "autonomous" mode and remembered commands.
 */
export function evaluateCommandPermission(
  command: string,
  autonomy: Autonomy,
  allowedCommands: readonly string[],
  blockedCommands: readonly string[] = [],
): CommandPermissionDecision {
  const matchedBlocked = command ? matchesAllowedCommand(command, blockedCommands) : null
  if (matchedBlocked) {
    return { decision: 'require_approval', matchedBlocked }
  }
  if (autonomy === 'autonomous') {
    return { decision: 'allow_autonomous' }
  }
  const matchedAllowed = command ? matchesAllowedCommand(command, allowedCommands) : null
  if (matchedAllowed) {
    return { decision: 'allow_remembered', matchedAllowed }
  }
  return { decision: 'require_approval' }
}
