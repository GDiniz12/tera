import { describe, expect, it } from 'vitest'
import {
  extractCommandPattern,
  hasShellOperators,
  matchesAllowedCommand,
  permissionLevelMeta,
} from '../src/shared/permissions'

describe('regras e matching de permissões de comando', () => {
  it('extrai padrões seguros para runners com subcomandos e mantém comandos genéricos exatos', () => {
    expect(extractCommandPattern('pnpm test')).toBe('pnpm test')
    expect(extractCommandPattern('pnpm vitest run tests/runs.test.ts')).toBe('pnpm vitest')
    expect(extractCommandPattern('npm run build -- --watch')).toBe('npm run build')
    expect(extractCommandPattern('git status -sb')).toBe('git status')
    expect(extractCommandPattern('echo controlled')).toBe('echo controlled')
    expect(extractCommandPattern('   ')).toBeNull()
  })

  it('nunca amplia comandos com operadores de shell para prefixos genéricos', () => {
    const chained = 'pnpm test && rm -rf dist'
    expect(hasShellOperators(chained)).toBe(true)
    expect(extractCommandPattern(chained)).toBe(chained)
    expect(matchesAllowedCommand(chained, ['pnpm test'])).toBeNull()
    expect(matchesAllowedCommand(chained, [chained])).toBe(chained)

    const piped = 'git status | cat'
    expect(hasShellOperators(piped)).toBe(true)
    expect(matchesAllowedCommand(piped, ['git status'])).toBeNull()
  })

  it('faz matching respeitando fronteira de palavra', () => {
    expect(matchesAllowedCommand('pnpm test', ['pnpm test'])).toBe('pnpm test')
    expect(matchesAllowedCommand('pnpm test --watch', ['pnpm test'])).toBe('pnpm test')
    expect(matchesAllowedCommand('pnpm test2', ['pnpm test'])).toBeNull()
    expect(matchesAllowedCommand('echo other', ['echo controlled'])).toBeNull()
  })

  it('expõe metadados claros para os dois níveis de permissão', () => {
    expect(permissionLevelMeta('approve').label).toBe('Pedir permissão')
    expect(permissionLevelMeta('autonomous').label).toBe('Acesso completo')
  })
})
