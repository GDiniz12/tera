import { useId, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, MessageCircleQuestion, Send } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import type { QuestionAnswer, QuestionItem, UserQuestion } from '../../../shared/types'

const OTHER_RADIO_VALUE = '__tera_other__'

interface LocalAnswerState {
  selectedOptionIds: string[]
  useOther: boolean
  otherText: string
}

function emptyAnswer(item: QuestionItem): LocalAnswerState {
  return {
    selectedOptionIds: [],
    useOther: item.options.length === 0,
    otherText: '',
  }
}

function isItemAnswered(item: QuestionItem, state?: LocalAnswerState): boolean {
  if (!state) return false
  if (state.selectedOptionIds.length > 0) return true
  const allowOther = item.allowOther !== false || item.options.length === 0
  if (allowOther && (item.options.length === 0 || state.useOther) && state.otherText.trim().length > 0) {
    return true
  }
  return false
}

function areAllRequiredAnswered(
  items: QuestionItem[],
  stateMap: Record<string, LocalAnswerState>,
): boolean {
  return items.every((item) =>
    item.required === false ? true : isItemAnswered(item, stateMap[item.id]),
  )
}

function toQuestionAnswers(
  items: QuestionItem[],
  stateMap: Record<string, LocalAnswerState>,
): Record<string, QuestionAnswer> {
  const result: Record<string, QuestionAnswer> = {}
  for (const item of items) {
    const state = stateMap[item.id] ?? emptyAnswer(item)
    const trimmedOther = state.otherText.trim()
    const allowOther = item.allowOther !== false || item.options.length === 0
    const includeOther =
      allowOther && trimmedOther.length > 0 && (item.options.length === 0 || state.useOther)
    result[item.id] = {
      selectedOptionIds: !item.multiSelect && state.useOther ? [] : state.selectedOptionIds,
      ...(includeOther ? { otherText: trimmedOther } : {}),
    }
  }
  return result
}

export function QuestionCard({
  question,
  onSubmit,
  onCancel,
}: {
  question: UserQuestion
  onSubmit: (answers: Record<string, QuestionAnswer>) => Promise<void> | void
  onCancel: () => Promise<void> | void
}) {
  const baseId = useId()
  const [activeIndex, setActiveIndex] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [answers, setAnswers] = useState<Record<string, LocalAnswerState>>(() =>
    Object.fromEntries(question.questions.map((item) => [item.id, emptyAnswer(item)])),
  )

  const items = question.questions
  const clampedIndex = Math.min(activeIndex, Math.max(items.length - 1, 0))
  const current = items[clampedIndex]
  const currentState = current ? (answers[current.id] ?? emptyAnswer(current)) : undefined

  const canSubmit = useMemo(() => areAllRequiredAnswered(items, answers), [items, answers])

  if (!current || !currentState) return null

  const hasMultiple = items.length > 1
  const isLast = clampedIndex === items.length - 1
  const hasOptions = current.options.length > 0
  const allowOther = current.allowOther !== false || !hasOptions
  const canAdvanceCurrent =
    current.required === false || isItemAnswered(current, currentState)
  const radioValue = currentState.useOther
    ? OTHER_RADIO_VALUE
    : (currentState.selectedOptionIds[0] ?? '')

  function buildNextAnswers(
    itemId: string,
    updater: (prev: LocalAnswerState) => LocalAnswerState,
  ): Record<string, LocalAnswerState> {
    const item = items.find((q) => q.id === itemId)
    const existing =
      answers[itemId] ??
      (item ? emptyAnswer(item) : { selectedOptionIds: [], useOther: false, otherText: '' })
    return { ...answers, [itemId]: updater(existing) }
  }

  function updateItem(itemId: string, updater: (prev: LocalAnswerState) => LocalAnswerState) {
    setAnswers((prev) => {
      const item = items.find((q) => q.id === itemId)
      const existing =
        prev[itemId] ??
        (item ? emptyAnswer(item) : { selectedOptionIds: [], useOther: false, otherText: '' })
      return { ...prev, [itemId]: updater(existing) }
    })
  }

  async function submitAnswers(stateMap: Record<string, LocalAnswerState>) {
    if (!areAllRequiredAnswered(items, stateMap) || submitting) return
    setSubmitting(true)
    try {
      await onSubmit(toQuestionAnswers(items, stateMap))
    } finally {
      setSubmitting(false)
    }
  }

  function advanceOrSubmit(stateMap: Record<string, LocalAnswerState>) {
    if (clampedIndex < items.length - 1) {
      setActiveIndex(clampedIndex + 1)
      return
    }
    if (areAllRequiredAnswered(items, stateMap)) {
      void submitAnswers(stateMap)
      return
    }
    const firstMissing = items.findIndex(
      (item) => item.required !== false && !isItemAnswered(item, stateMap[item.id]),
    )
    if (firstMissing >= 0) {
      setActiveIndex(firstMissing)
    }
  }

  function handleRadioChange(item: QuestionItem, value: string) {
    if (submitting) return
    if (value === OTHER_RADIO_VALUE) {
      updateItem(item.id, (prev) => ({
        ...prev,
        selectedOptionIds: [],
        useOther: true,
      }))
      return
    }
    const nextAnswers = buildNextAnswers(item.id, (prev) => ({
      ...prev,
      selectedOptionIds: [value],
      useOther: false,
    }))
    setAnswers(nextAnswers)
    advanceOrSubmit(nextAnswers)
  }

  function handleCheckboxToggle(item: QuestionItem, optionId: string, checked: boolean) {
    updateItem(item.id, (prev) => {
      const next = checked
        ? [...prev.selectedOptionIds.filter((id) => id !== optionId), optionId]
        : prev.selectedOptionIds.filter((id) => id !== optionId)
      return { ...prev, selectedOptionIds: next }
    })
  }

  function handleOtherCheckboxToggle(item: QuestionItem, checked: boolean) {
    updateItem(item.id, (prev) => ({
      ...prev,
      useOther: checked,
    }))
  }

  function handleOtherTextChange(item: QuestionItem, value: string) {
    updateItem(item.id, (prev) => ({
      ...prev,
      otherText: value,
      useOther: true,
      selectedOptionIds: !item.multiSelect && value.trim() ? [] : prev.selectedOptionIds,
    }))
  }

  async function handleCancel() {
    if (submitting) return
    setSubmitting(true)
    try {
      await onCancel()
    } finally {
      setSubmitting(false)
    }
  }

  const showPrimaryAction =
    current.multiSelect ||
    !hasOptions ||
    currentState.useOther ||
    current.required === false ||
    isItemAnswered(current, currentState)

  return (
    <Card className="gap-3 border-primary/40 py-3 shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between gap-2 px-4 py-0">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <MessageCircleQuestion className="size-4 shrink-0 text-primary" />
            <CardTitle className="truncate text-sm">
              {question.title || 'Pergunta do agente'}
            </CardTitle>
          </div>
          {question.description && (
            <CardDescription className="text-xs">{question.description}</CardDescription>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {current.multiSelect && <Badge variant="outline">Múltipla escolha</Badge>}
          <Badge variant="secondary">
            {hasMultiple ? `${clampedIndex + 1} de ${items.length}` : 'Aguardando resposta'}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-3 px-4 py-0">
        <div className="max-h-80 overflow-y-auto pr-1">
          <FieldSet className="gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {current.header && (
                <Badge variant="outline" className="text-[11px]">
                  {current.header}
                </Badge>
              )}
              <FieldLegend variant="label" className="mb-0 text-sm leading-snug">
                {current.question}
              </FieldLegend>
            </div>

            {hasOptions && !current.multiSelect && (
              <RadioGroup
                value={radioValue}
                onValueChange={(value) => handleRadioChange(current, value)}
                disabled={submitting}
              >
                {current.options.map((option, optIdx) => {
                  const optInputId = `${baseId}-${current.id}-opt-${optIdx}`
                  return (
                    <FieldLabel key={option.id} htmlFor={optInputId}>
                      <Field orientation="horizontal">
                        <RadioGroupItem
                          id={optInputId}
                          value={option.id}
                          onClick={() => {
                            if (!submitting && radioValue === option.id) {
                              advanceOrSubmit(answers)
                            }
                          }}
                        />
                        <FieldContent>
                          <FieldTitle className="text-xs font-medium">{option.label}</FieldTitle>
                          {option.description && (
                            <FieldDescription className="text-xs">
                              {option.description}
                            </FieldDescription>
                          )}
                        </FieldContent>
                      </Field>
                    </FieldLabel>
                  )
                })}

                {allowOther && (
                  <FieldLabel htmlFor={`${baseId}-${current.id}-other-radio`}>
                    <Field orientation="horizontal">
                      <RadioGroupItem
                        id={`${baseId}-${current.id}-other-radio`}
                        value={OTHER_RADIO_VALUE}
                      />
                      <FieldContent className={currentState.useOther ? 'gap-1.5' : undefined}>
                        <FieldTitle className="text-xs font-medium">Outro</FieldTitle>
                        {currentState.useOther && (
                          <Input
                            autoFocus
                            type={current.secret ? 'password' : 'text'}
                            value={currentState.otherText}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleOtherTextChange(current, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault()
                                if (canAdvanceCurrent) {
                                  advanceOrSubmit(answers)
                                }
                              }
                            }}
                            placeholder={current.placeholder || 'Digite sua resposta…'}
                            disabled={submitting}
                            aria-label="Outra resposta"
                          />
                        )}
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                )}
              </RadioGroup>
            )}

            {hasOptions && current.multiSelect && (
              <FieldGroup data-slot="checkbox-group" className="gap-2">
                {current.options.map((option, optIdx) => {
                  const optInputId = `${baseId}-${current.id}-chk-${optIdx}`
                  const checked = currentState.selectedOptionIds.includes(option.id)
                  return (
                    <FieldLabel key={option.id} htmlFor={optInputId}>
                      <Field orientation="horizontal">
                        <Checkbox
                          id={optInputId}
                          checked={checked}
                          onCheckedChange={(val) =>
                            handleCheckboxToggle(current, option.id, val === true)
                          }
                          disabled={submitting}
                        />
                        <FieldContent>
                          <FieldTitle className="text-xs font-medium">{option.label}</FieldTitle>
                          {option.description && (
                            <FieldDescription className="text-xs">
                              {option.description}
                            </FieldDescription>
                          )}
                        </FieldContent>
                      </Field>
                    </FieldLabel>
                  )
                })}

                {allowOther && (
                  <FieldLabel htmlFor={`${baseId}-${current.id}-other-multi`}>
                    <Field orientation="horizontal">
                      <Checkbox
                        id={`${baseId}-${current.id}-other-multi`}
                        checked={currentState.useOther}
                        onCheckedChange={(val) => handleOtherCheckboxToggle(current, val === true)}
                        disabled={submitting}
                      />
                      <FieldContent className={currentState.useOther ? 'gap-1.5' : undefined}>
                        <FieldTitle className="text-xs font-medium">Outro</FieldTitle>
                        {currentState.useOther && (
                          <Input
                            autoFocus
                            type={current.secret ? 'password' : 'text'}
                            value={currentState.otherText}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleOtherTextChange(current, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault()
                                if (canAdvanceCurrent) {
                                  advanceOrSubmit(answers)
                                }
                              }
                            }}
                            placeholder={current.placeholder || 'Digite sua resposta…'}
                            disabled={submitting}
                            aria-label="Outra resposta"
                          />
                        )}
                      </FieldContent>
                    </Field>
                  </FieldLabel>
                )}
              </FieldGroup>
            )}

            {!hasOptions && (
              <Field>
                {current.secret ? (
                  <Input
                    autoFocus
                    id={`${baseId}-${current.id}-text`}
                    type="password"
                    value={currentState.otherText}
                    onChange={(e) => handleOtherTextChange(current, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        if (canAdvanceCurrent) {
                          advanceOrSubmit(answers)
                        }
                      }
                    }}
                    placeholder={current.placeholder || 'Digite sua resposta…'}
                    disabled={submitting}
                    aria-label={current.question}
                  />
                ) : (
                  <Textarea
                    autoFocus
                    id={`${baseId}-${current.id}-text`}
                    rows={3}
                    value={currentState.otherText}
                    onChange={(e) => handleOtherTextChange(current, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault()
                        if (canAdvanceCurrent) {
                          advanceOrSubmit(answers)
                        }
                      }
                    }}
                    placeholder={current.placeholder || 'Digite sua resposta…'}
                    disabled={submitting}
                    aria-label={current.question}
                  />
                )}
              </Field>
            )}
          </FieldSet>
        </div>
      </CardContent>

      <CardFooter className="flex flex-wrap items-center justify-between gap-2 px-4 py-0">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleCancel()}
            disabled={submitting}
          >
            Pular
          </Button>
          {hasMultiple && clampedIndex > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setActiveIndex((idx) => Math.max(0, idx - 1))}
              disabled={submitting}
            >
              <ChevronLeft data-icon="inline-start" />
              Voltar
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {showPrimaryAction &&
            (isLast ? (
              <Button
                type="button"
                size="sm"
                onClick={() => void submitAnswers(answers)}
                disabled={!canSubmit || submitting}
              >
                <Send data-icon="inline-start" />
                Enviar
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={() => setActiveIndex((idx) => Math.min(items.length - 1, idx + 1))}
                disabled={!canAdvanceCurrent || submitting}
              >
                Próxima
                <ChevronRight data-icon="inline-end" />
              </Button>
            ))}
        </div>
      </CardFooter>
    </Card>
  )
}
