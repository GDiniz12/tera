import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input'
import { ModelSelector, type ModelSelection } from './model-selector'
import { PermissionSelector } from './permission-selector'
import type { Autonomy, ModelOption, Provider, ProviderInfo } from '../../../shared/types'

/**
 * Composable chat prompt box built on `@ai-elements/prompt-input` with an inline model selector.
 */
export function PromptComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  placeholder,
  ariaLabel,
  providers,
  modelValue,
  onModelChange,
  scopedProvider,
  extraModels,
  modelDisabled,
  autonomy,
  onAutonomyChange,
  autonomyDisabled,
  running = false,
  submitting = false,
  submitDisabled = false,
  submitLabel = 'Enviar',
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void | Promise<void>
  onStop?: () => void
  placeholder: string
  ariaLabel: string
  providers: ProviderInfo[]
  modelValue: ModelSelection | null
  onModelChange: (selection: ModelSelection) => void
  scopedProvider?: Provider
  extraModels?: ModelOption[]
  modelDisabled?: boolean
  autonomy?: Autonomy
  onAutonomyChange?: (autonomy: Autonomy) => void
  autonomyDisabled?: boolean
  running?: boolean
  submitting?: boolean
  submitDisabled?: boolean
  submitLabel?: string
}) {
  const canSubmit = !running && !submitting && !submitDisabled && Boolean(value.trim())

  return (
    <PromptInput
      onSubmit={() => {
        if (!canSubmit) return
        return onSubmit()
      }}
    >
      <PromptInputBody>
        <PromptInputTextarea
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (running && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
            }
          }}
        />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools>
          <ModelSelector
            providers={providers}
            scopedProvider={scopedProvider}
            extraModels={extraModels}
            value={modelValue}
            onChange={onModelChange}
            disabled={modelDisabled}
            size="sm"
            className="min-w-0 max-w-72 border-transparent bg-transparent shadow-none hover:bg-muted/60 dark:bg-transparent dark:hover:bg-muted/60"
          />
          {autonomy && onAutonomyChange && (
            <PermissionSelector
              value={autonomy}
              onChange={onAutonomyChange}
              disabled={autonomyDisabled}
              size="sm"
              className="border-transparent bg-transparent shadow-none hover:bg-muted/60 dark:bg-transparent dark:hover:bg-muted/60"
            />
          )}
        </PromptInputTools>
        <PromptInputSubmit
          status={running ? 'streaming' : submitting ? 'submitted' : 'ready'}
          onStop={onStop}
          disabled={!running && !canSubmit}
          aria-label={running ? 'Cancelar' : submitLabel}
          title={running ? 'Cancelar' : submitLabel}
        />
      </PromptInputFooter>
    </PromptInput>
  )
}
