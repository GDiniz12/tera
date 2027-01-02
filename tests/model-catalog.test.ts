import { describe, expect, it } from 'vitest'
import {
  defaultModelSelection,
  effortLabel,
  findGroupedSelection,
  groupProviderModels,
  isValidModelSelection,
} from '../src/renderer/src/lib/model-catalog'
import type { ProviderInfo } from '../src/shared/types'

describe('Catálogo de modelos e esforços', () => {
  it('agrupa variantes do Antigravity sem sufixo de esforço no nome e preserva nomes sem esforço', () => {
    const groups = groupProviderModels('antigravity', [
      { id: 'gemini-4-hydrogen-high', name: 'Gemini 4 Hydrogen (High)' },
      { id: 'gemini-4-hydrogen-low', name: 'Gemini 4 Hydrogen (Low)' },
      { id: 'gemini-4-hydrogen-xhigh', name: 'Gemini 4 Hydrogen (XHigh)' },
      { id: 'gemini-4-hydrogen-medium', name: 'Gemini 4 Hydrogen (Medium)' },
      { id: 'gemini-pro-orchestrator-neon', name: 'Orchestrator (Neon)' },
      { id: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)' },
    ])

    expect(groups.map((g) => g.name)).toEqual([
      'Gemini 4 Hydrogen',
      'Orchestrator (Neon)',
      'Orchestrator (Carbon)',
    ])

    const hydrogen = groups[0]
    expect(hydrogen.efforts).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(hydrogen.defaultEffort).toBe('medium')
    expect(hydrogen.resolve('low')).toEqual({ model: 'gemini-4-hydrogen-low', effort: 'low' })
    expect(hydrogen.resolve('xhigh')).toEqual({
      model: 'gemini-4-hydrogen-xhigh',
      effort: 'xhigh',
    })

    const matched = findGroupedSelection(groups, 'gemini-4-hydrogen-high')
    expect(matched?.group.name).toBe('Gemini 4 Hydrogen')
    expect(matched?.effort).toBe('high')

    expect(groups[1].efforts).toEqual([])
    expect(groups[1].resolve()).toEqual({ model: 'gemini-pro-orchestrator-neon', effort: undefined })
  })

  it('expõe esforços do Codex mantendo o mesmo ID de modelo e formata rótulos', () => {
    const groups = groupProviderModels('codex', [
      {
        id: 'gpt-5.4',
        name: 'GPT-5.4',
        efforts: ['high', 'low', 'medium'],
        defaultEffort: 'medium',
      },
    ])

    expect(groups).toHaveLength(1)
    expect(groups[0].efforts).toEqual(['low', 'medium', 'high'])
    expect(groups[0].defaultEffort).toBe('medium')
    expect(groups[0].resolve('high')).toEqual({ model: 'gpt-5.4', effort: 'high' })
    expect(groups[0].resolve('xhigh')).toEqual({ model: 'gpt-5.4', effort: 'medium' })

    const matched = findGroupedSelection(groups, 'gpt-5.4', 'low')
    expect(matched?.group.name).toBe('GPT-5.4')
    expect(matched?.effort).toBe('low')

    expect(effortLabel('low')).toBe('Low')
    expect(effortLabel('xhigh')).toBe('XHigh')
  })

  it('permite selecionar modelo local detectado em disco mesmo quando o servidor está parado', () => {
    const providers: ProviderInfo[] = [
      {
        provider: 'antigravity',
        available: true,
        connected: true,
        version: '1.0.0',
        path: 'agy',
        models: [{ id: 'gemini-pro', name: 'Gemini Pro' }],
      },
      {
        provider: 'local',
        available: false,
        connected: false,
        version: '',
        path: '',
        models: [],
        local: {
          status: 'installed-stopped',
          runtimes: [
            {
              id: 'lmstudio',
              label: 'LM Studio',
              status: 'installed',
              models: ['Llama-3.2-3B-Instruct-Q4_K_M'],
            },
          ],
          installedModels: ['Llama-3.2-3B-Instruct-Q4_K_M'],
        },
      },
    ]

    // Prefere provedor conectado por padrão
    expect(defaultModelSelection(providers)).toEqual({
      provider: 'antigravity',
      model: 'gemini-pro',
      effort: undefined,
    })

    // Aceita seleção explícita do modelo local detectado no disco
    expect(
      isValidModelSelection(
        { provider: 'local', model: 'Llama-3.2-3B-Instruct-Q4_K_M' },
        providers,
      ),
    ).toBe(true)

    // Quando apenas o modelo local em disco existe, usa-o como padrão
    expect(defaultModelSelection([providers[1]])).toEqual({
      provider: 'local',
      model: 'Llama-3.2-3B-Instruct-Q4_K_M',
      effort: undefined,
    })
  })
})
