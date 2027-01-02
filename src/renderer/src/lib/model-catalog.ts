import type { ModelOption, Provider, ProviderInfo } from '../../../shared/types'
import { PROVIDER_ORDER } from './providers'

export interface ModelSelection {
  provider: Provider
  model: string
  effort?: string
}

export function selectableModelsForProvider(info?: ProviderInfo): ModelOption[] {
  if (!info) return []
  if (info.models.length > 0) return info.models
  if (info.provider === 'local' && info.local?.installedModels.length) {
    return info.local.installedModels.map((id) => ({ id, name: id }))
  }
  return []
}

export function isProviderSelectable(info?: ProviderInfo): boolean {
  if (!info) return false
  if (info.available && info.connected) return true
  return info.provider === 'local' && (info.local?.installedModels.length ?? 0) > 0
}

export interface DefaultModelPreferences {
  defaultProvider?: Provider | ''
  defaultModel?: string
  defaultEffort?: string
  hiddenProviders?: readonly Provider[]
}

export function filterVisibleProviders(
  providers: ProviderInfo[],
  hiddenProviders?: readonly Provider[],
): ProviderInfo[] {
  if (!hiddenProviders || hiddenProviders.length === 0) return providers
  const hidden = new Set(hiddenProviders)
  return providers.filter((item) => !hidden.has(item.provider))
}

export function defaultModelSelection(
  providers: ProviderInfo[],
  preferences?: DefaultModelPreferences,
): ModelSelection | null {
  const visible = filterVisibleProviders(providers, preferences?.hiddenProviders)
  if (preferences?.defaultProvider) {
    const preferred: ModelSelection = {
      provider: preferences.defaultProvider,
      model: preferences.defaultModel ?? '',
      ...(preferences.defaultEffort ? { effort: preferences.defaultEffort } : {}),
    }
    if (isValidModelSelection(preferred, visible)) {
      return preferred
    }
  }
  const ordered = PROVIDER_ORDER.map((provider) =>
    visible.find((item) => item.provider === provider),
  ).filter((item): item is ProviderInfo => Boolean(item))
  const chosen =
    ordered.find((item) => item.available && item.connected) ??
    ordered.find((item) => isProviderSelectable(item))
  if (!chosen) return null
  const models = selectableModelsForProvider(chosen)
  const grouped = groupProviderModels(chosen.provider, models)
  const first = grouped[0]
  if (!first) return { provider: chosen.provider, model: '' }
  const resolved = first.resolve(first.defaultEffort)
  return {
    provider: chosen.provider,
    model: resolved.model,
    effort: resolved.effort,
  }
}

export function isValidModelSelection(
  selection: ModelSelection | null,
  providers: ProviderInfo[],
): boolean {
  if (!selection) return false
  const info = providers.find((item) => item.provider === selection.provider)
  if (!isProviderSelectable(info)) return false
  const models = selectableModelsForProvider(info)
  if (models.length === 0) return selection.model === ''
  const grouped = groupProviderModels(info!.provider, models)
  return findGroupedSelection(grouped, selection.model, selection.effort) !== null
}

export const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

const EFFORT_LABELS: Record<string, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
}

export interface GroupedModel {
  key: string
  name: string
  efforts: string[]
  defaultEffort?: string
  resolve: (effort?: string) => { model: string; effort?: string }
  matches: (modelId: string, effort?: string) => { matched: boolean; effort?: string }
}

/**
 * Formats an effort key into a concise UI label.
 */
export function effortLabel(effort: string): string {
  const normalized = effort.trim().toLowerCase()
  if (EFFORT_LABELS[normalized]) return EFFORT_LABELS[normalized]
  if (!normalized) return ''
  return normalized.charAt(0).toUpperCase() + normalized.slice(1)
}

function sortEfforts(efforts: string[]): string[] {
  const unique = [...new Set(efforts.map((item) => item.trim().toLowerCase()).filter(Boolean))]
  return unique.sort((a, b) => {
    const indexA = EFFORT_ORDER.indexOf(a as (typeof EFFORT_ORDER)[number])
    const indexB = EFFORT_ORDER.indexOf(b as (typeof EFFORT_ORDER)[number])
    if (indexA === -1 && indexB === -1) return 0
    if (indexA === -1) return 1
    if (indexB === -1) return -1
    return indexA - indexB
  })
}

function pickDefaultEffort(efforts: string[], preferred?: string): string | undefined {
  if (efforts.length === 0) return undefined
  const normalized = preferred?.trim().toLowerCase()
  if (normalized && efforts.includes(normalized)) return normalized
  if (efforts.includes('medium')) return 'medium'
  if (efforts.includes('high')) return 'high'
  return efforts[0]
}

function extractEffortSuffix(model: ModelOption): { baseName: string; effort: string } | null {
  const trimmed = model.name.trim()
  const parenMatch = trimmed.match(/^(.*?)\s*\((none|minimal|low|medium|high|xhigh|max)\)\s*$/i)
  if (parenMatch && parenMatch[1].trim()) {
    return {
      baseName: parenMatch[1].trim(),
      effort: parenMatch[2].toLowerCase(),
    }
  }
  const spaceMatch = trimmed.match(/^(.*?)\s+(?:-\s*)?(none|minimal|low|medium|high|xhigh|max)\s*$/i)
  if (spaceMatch && spaceMatch[1].trim()) {
    const effort = spaceMatch[2].toLowerCase()
    if (model.id.trim().toLowerCase().endsWith(`-${effort}`)) {
      return {
        baseName: spaceMatch[1].trim(),
        effort,
      }
    }
  }
  return null
}

/**
 * Groups provider model variants (such as Antigravity effort suffixes or Codex effort lists)
 * into clean base models paired with selectable effort levels.
 */
export function groupProviderModels(provider: Provider, models: ModelOption[]): GroupedModel[] {
  if (models.length === 0) {
    return [
      {
        key: `${provider}:default`,
        name: 'Padrão da CLI',
        efforts: [],
        resolve: () => ({ model: '', effort: undefined }),
        matches: (id) => ({ matched: id === '' }),
      },
    ]
  }

  type Bucket =
    | { kind: 'single'; model: ModelOption }
    | { kind: 'grouped'; baseName: string; idByEffort: Record<string, string> }

  const buckets: Bucket[] = []
  const byBase = new Map<string, Extract<Bucket, { kind: 'grouped' }>>()

  for (const model of models) {
    if (model.efforts && model.efforts.length > 0) {
      buckets.push({ kind: 'single', model })
      continue
    }
    const parsed = extractEffortSuffix(model)
    if (!parsed) {
      buckets.push({ kind: 'single', model })
      continue
    }
    const bucketKey = parsed.baseName.toLowerCase()
    let bucket = byBase.get(bucketKey)
    if (!bucket) {
      bucket = { kind: 'grouped', baseName: parsed.baseName, idByEffort: {} }
      byBase.set(bucketKey, bucket)
      buckets.push(bucket)
    }
    if (!bucket.idByEffort[parsed.effort]) {
      bucket.idByEffort[parsed.effort] = model.id
    }
  }

  return buckets.map((bucket) => {
    if (bucket.kind === 'single') {
      const { model } = bucket
      const efforts = sortEfforts(model.efforts ?? [])
      const defaultEffort = pickDefaultEffort(efforts, model.defaultEffort)
      return {
        key: `${provider}:${model.id}`,
        name: model.name,
        efforts,
        defaultEffort,
        resolve: (effort) => {
          if (efforts.length === 0) return { model: model.id, effort: undefined }
          const normalized = effort?.trim().toLowerCase()
          const chosen = normalized && efforts.includes(normalized) ? normalized : defaultEffort
          return { model: model.id, effort: chosen }
        },
        matches: (id, effort) => {
          if (id !== model.id) return { matched: false }
          if (efforts.length === 0) return { matched: true }
          const normalized = effort?.trim().toLowerCase()
          return {
            matched: true,
            effort: normalized && efforts.includes(normalized) ? normalized : defaultEffort,
          }
        },
      }
    }

    const { baseName, idByEffort } = bucket
    const efforts = sortEfforts(Object.keys(idByEffort))
    const defaultEffort = pickDefaultEffort(efforts)
    return {
      key: `${provider}:${baseName.toLowerCase()}`,
      name: baseName,
      efforts,
      defaultEffort,
      resolve: (effort) => {
        const normalized = effort?.trim().toLowerCase()
        const chosen = (normalized && idByEffort[normalized] ? normalized : defaultEffort) ?? efforts[0]
        return { model: idByEffort[chosen], effort: chosen }
      },
      matches: (id) => {
        const found = efforts.find((effort) => idByEffort[effort] === id)
        return found ? { matched: true, effort: found } : { matched: false }
      },
    }
  })
}

/**
 * Finds the matching grouped model and active effort for a raw model ID and optional effort.
 */
export function findGroupedSelection(
  groups: GroupedModel[],
  modelId: string,
  effort?: string,
): { group: GroupedModel; effort?: string } | null {
  for (const group of groups) {
    const match = group.matches(modelId, effort)
    if (match.matched) {
      return { group, effort: match.effort }
    }
  }
  return null
}
