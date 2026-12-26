import type { ModelOption } from '../../shared/types'

export type RawEffort =
  | string
  | {
      reasoningEffort?: string
      effort?: string
    }

export type RawModel = {
  id?: string
  model?: string
  modelId?: string
  displayName?: string
  name?: string
  hidden?: boolean
  defaultReasoningEffort?: string
  supportedReasoningEfforts?: RawEffort[]
}

/**
 * Normalizes raw provider model descriptors into deduplicated `ModelOption` items.
 */
export function normalizeModels(items: RawModel[]): ModelOption[] {
  const seen = new Set<string>()
  const models: ModelOption[] = []
  for (const item of items) {
    if (item.hidden === true) continue
    const id = (item.id || item.modelId || item.model || '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const name = (item.displayName || item.name || id).trim() || id

    const efforts: string[] = []
    const seenEfforts = new Set<string>()
    for (const rawEffort of item.supportedReasoningEfforts ?? []) {
      const value = (
        typeof rawEffort === 'string'
          ? rawEffort
          : rawEffort.reasoningEffort || rawEffort.effort || ''
      )
        .trim()
        .toLowerCase()
      if (!value || seenEfforts.has(value)) continue
      seenEfforts.add(value)
      efforts.push(value)
    }

    const defaultEffort = item.defaultReasoningEffort?.trim().toLowerCase() || undefined

    models.push({
      id,
      name,
      ...(efforts.length > 0 ? { efforts } : {}),
      ...(defaultEffort ? { defaultEffort } : {}),
    })
  }
  return models
}
