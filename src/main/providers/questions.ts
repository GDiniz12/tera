import type {
  QuestionAnswer,
  QuestionItem,
  QuestionOption,
} from '../../shared/types'

function normalizeOptions(raw: unknown): QuestionOption[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const options: QuestionOption[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (typeof item === 'string') {
      const label = item.trim()
      if (!label || seen.has(label)) continue
      seen.add(label)
      options.push({ id: label, label })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const rawValue =
      typeof record.value === 'string' && record.value.trim()
        ? record.value.trim()
        : typeof record.id === 'string' && record.id.trim()
          ? record.id.trim()
          : ''
    const rawLabel =
      typeof record.label === 'string' && record.label.trim()
        ? record.label.trim()
        : rawValue
    if (!rawLabel) continue
    const id = rawValue || rawLabel
    if (seen.has(id)) continue
    seen.add(id)
    const description =
      typeof record.description === 'string' && record.description.trim()
        ? record.description.trim()
        : undefined
    options.push({
      id,
      label: rawLabel,
      ...(description ? { description } : {}),
    })
  }
  return options
}

export function resolveQuestionAnswerValues(
  question: QuestionItem,
  answer?: QuestionAnswer,
): string[] {
  if (!answer) return []
  const optionMap = new Map(question.options.map((opt) => [opt.id, opt]))
  const values: string[] = []
  for (const optionId of answer.selectedOptionIds) {
    const option = optionMap.get(optionId)
    if (option) values.push(option.label)
  }
  const other = answer.otherText?.trim()
  if (other) values.push(other)
  return values
}

export function resolveQuestionAnswerIds(
  question: QuestionItem,
  answer?: QuestionAnswer,
): string[] {
  if (!answer) return []
  const optionSet = new Set(question.options.map((opt) => opt.id))
  const values: string[] = []
  for (const optionId of answer.selectedOptionIds) {
    if (optionSet.has(optionId)) values.push(optionId)
  }
  const other = answer.otherText?.trim()
  if (other) values.push(other)
  return values
}

export function parseClaudeQuestions(input: Record<string, unknown>): QuestionItem[] {
  const rawList = Array.isArray(input.questions) ? input.questions : []
  const items: QuestionItem[] = []
  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i]
    if (!raw || typeof raw !== 'object') continue
    const record = raw as Record<string, unknown>
    const questionText =
      typeof record.question === 'string' && record.question.trim()
        ? record.question.trim()
        : ''
    if (!questionText) continue
    const header =
      typeof record.header === 'string' && record.header.trim()
        ? record.header.trim()
        : undefined
    const options = normalizeOptions(record.options)
    items.push({
      id: `q_${i}`,
      ...(header ? { header } : {}),
      question: questionText,
      options,
      multiSelect: Boolean(record.multiSelect),
      allowOther: true,
      required: true,
    })
  }
  return items
}

export function formatClaudeQuestionAnswers(
  questions: QuestionItem[],
  answers: Record<string, QuestionAnswer>,
): Record<string, string> {
  const result: Record<string, string> = {}
  for (const question of questions) {
    const values = resolveQuestionAnswerValues(question, answers[question.id])
    if (values.length > 0) {
      result[question.question] = values.join(', ')
    }
  }
  return result
}

export function parseCodexUserInputQuestions(params: Record<string, unknown>): QuestionItem[] {
  const rawList = Array.isArray(params.questions) ? params.questions : []
  const items: QuestionItem[] = []
  const seenIds = new Set<string>()
  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i]
    if (!raw || typeof raw !== 'object') continue
    const record = raw as Record<string, unknown>
    const rawId = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : `q_${i}`
    const id = seenIds.has(rawId) ? `${rawId}_${i}` : rawId
    seenIds.add(id)
    const questionText =
      typeof record.question === 'string' && record.question.trim()
        ? record.question.trim()
        : typeof record.prompt === 'string' && record.prompt.trim()
          ? record.prompt.trim()
          : 'Responda para continuar'
    const header =
      typeof record.header === 'string' && record.header.trim()
        ? record.header.trim()
        : undefined
    const options = normalizeOptions(record.options)
    const allowOther =
      options.length === 0
        ? true
        : record.isOther !== undefined
          ? Boolean(record.isOther)
          : true
    items.push({
      id,
      ...(header ? { header } : {}),
      question: questionText,
      options,
      multiSelect: Boolean(record.multiSelect),
      allowOther,
      required: true,
      ...(record.isSecret ? { secret: true } : {}),
    })
  }
  return items
}

export function formatCodexUserInputResponse(
  questions: QuestionItem[],
  answers: Record<string, QuestionAnswer>,
): { answers: Record<string, { answers: string[] }> } {
  const mapped: Record<string, { answers: string[] }> = {}
  for (const question of questions) {
    const values = resolveQuestionAnswerIds(question, answers[question.id])
    mapped[question.id] = { answers: values }
  }
  return { answers: mapped }
}

export type ElicitationFieldType = 'string' | 'number' | 'integer' | 'boolean' | 'array'

function extractSchemaOptions(schema: Record<string, unknown>): QuestionOption[] {
  if (Array.isArray(schema.enum)) {
    const enumNames = Array.isArray(schema.enumNames) ? schema.enumNames : []
    return schema.enum
      .map((val, idx) => {
        const id = String(val)
        const label =
          typeof enumNames[idx] === 'string' && enumNames[idx].trim()
            ? enumNames[idx].trim()
            : id
        return { id, label }
      })
      .filter((opt) => opt.id.length > 0)
  }
  const variants = Array.isArray(schema.oneOf)
    ? schema.oneOf
    : Array.isArray(schema.anyOf)
      ? schema.anyOf
      : null
  if (variants) {
    return variants
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null
        const rec = entry as Record<string, unknown>
        if (rec.const === undefined) return null
        const id = String(rec.const)
        const label = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : id
        return { id, label }
      })
      .filter((opt): opt is QuestionOption => opt !== null)
  }
  return []
}

function normalizeLabel(value?: string): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

function isAcpOtherFieldForPrevious(
  prevKey: string,
  prevItem: QuestionItem,
  prevType: ElicitationFieldType,
  key: string,
  title: string,
  description: string | undefined,
): boolean {
  if (prevItem.options.length === 0 || prevType === 'boolean') return false

  const normPrevKey = prevKey.trim().toLowerCase()
  const normKey = key.trim().toLowerCase()
  const otherKeySuffixes = ['_other', '-other', 'other', '_custom', '-custom', 'custom', '_text', '_freeform']
  if (
    otherKeySuffixes.some((suffix) => normKey === `${normPrevKey}${suffix}`) ||
    /^(other|other_text|other_response|outro|custom)$/.test(normKey)
  ) {
    return true
  }

  const normTitle = normalizeLabel(title)
  const normDesc = normalizeLabel(description)
  const normPrevQuestion = normalizeLabel(prevItem.question)
  const normPrevHeader = normalizeLabel(prevItem.header)

  if (/^(other|outro|outra resposta|custom|other\s*\(.*\)|outro\s*\(.*\))$/.test(normTitle)) {
    return true
  }

  const matchesPreviousText = (candidate: string) => {
    if (!candidate) return false
    if (candidate === normPrevQuestion || (normPrevHeader && candidate === normPrevHeader)) {
      return true
    }
    const base = normPrevQuestion || normPrevHeader
    if (!base) return false
    return (
      candidate.startsWith(base) &&
      /^[\s\-–—:([]*(other|outro|outra resposta|custom|specify|especifique)/i.test(
        candidate.slice(base.length),
      )
    )
  }

  return matchesPreviousText(normTitle) || matchesPreviousText(normDesc)
}

function convertAcpScalar(value: string, type: Exclude<ElicitationFieldType, 'array'>): unknown {
  if (type === 'boolean') {
    return value === 'true'
  }
  if (type === 'number' || type === 'integer') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? (type === 'integer' ? Math.trunc(parsed) : parsed) : value
  }
  return value
}

export function parseAcpElicitationQuestions(params: Record<string, unknown>): {
  title?: string
  description?: string
  questions: QuestionItem[]
  fieldTypes: Record<string, ElicitationFieldType>
  otherKeys: Record<string, string>
} | null {
  const mode = typeof params.mode === 'string' ? params.mode : 'form'
  if (mode !== 'form') return null

  const schema =
    params.requestedSchema && typeof params.requestedSchema === 'object'
      ? (params.requestedSchema as Record<string, unknown>)
      : null
  const properties =
    schema?.properties && typeof schema.properties === 'object'
      ? (schema.properties as Record<string, unknown>)
      : null
  if (!properties) return null

  const requiredSet = new Set(
    Array.isArray(schema?.required)
      ? schema.required.filter((item): item is string => typeof item === 'string')
      : [],
  )
  const questions: QuestionItem[] = []
  const fieldTypes: Record<string, ElicitationFieldType> = {}
  const otherKeys: Record<string, string> = {}

  for (const [key, rawProp] of Object.entries(properties)) {
    if (!rawProp || typeof rawProp !== 'object') continue
    const prop = rawProp as Record<string, unknown>
    const propType: ElicitationFieldType =
      prop.type === 'boolean' ||
      prop.type === 'number' ||
      prop.type === 'integer' ||
      prop.type === 'array'
        ? prop.type
        : 'string'

    const title = typeof prop.title === 'string' && prop.title.trim() ? prop.title.trim() : key
    const description =
      typeof prop.description === 'string' && prop.description.trim()
        ? prop.description.trim()
        : undefined

    let options: QuestionOption[]
    let multiSelect = false
    let allowOther = false

    if (propType === 'array') {
      const itemsSchema =
        prop.items && typeof prop.items === 'object'
          ? (prop.items as Record<string, unknown>)
          : null
      options = itemsSchema ? extractSchemaOptions(itemsSchema) : []
      multiSelect = options.length > 0
      allowOther = options.length === 0
    } else if (propType === 'boolean') {
      options = [
        { id: 'true', label: 'Sim' },
        { id: 'false', label: 'Não' },
      ]
    } else {
      options = extractSchemaOptions(prop)
      allowOther = options.length === 0
    }

    const prevItem = questions[questions.length - 1]
    if (
      prevItem &&
      !otherKeys[prevItem.id] &&
      propType === 'string' &&
      options.length === 0 &&
      isAcpOtherFieldForPrevious(
        prevItem.id,
        prevItem,
        fieldTypes[prevItem.id] ?? 'string',
        key,
        title,
        description,
      )
    ) {
      prevItem.allowOther = true
      prevItem.required = prevItem.required || requiredSet.has(key)
      otherKeys[prevItem.id] = key
      fieldTypes[key] = 'string'
      continue
    }

    fieldTypes[key] = propType
    questions.push({
      id: key,
      header: title,
      question: description || title,
      options,
      multiSelect,
      allowOther,
      required: requiredSet.has(key),
    })
  }

  if (questions.length === 0) return null

  const message =
    typeof params.message === 'string' && params.message.trim()
      ? params.message.trim()
      : undefined
  return {
    title: 'Pergunta do agente',
    ...(message ? { description: message } : {}),
    questions,
    fieldTypes,
    otherKeys,
  }
}

export function formatAcpElicitationContent(
  questions: QuestionItem[],
  fieldTypes: Record<string, ElicitationFieldType>,
  answers: Record<string, QuestionAnswer>,
  otherKeys: Record<string, string> = {},
): Record<string, unknown> {
  const content: Record<string, unknown> = {}
  for (const question of questions) {
    const answer = answers[question.id]
    if (!answer) continue
    const type = fieldTypes[question.id] ?? 'string'
    const otherKey = otherKeys[question.id]
    const optionSet = new Set(question.options.map((opt) => opt.id))
    const selectedIds = answer.selectedOptionIds.filter((optId) => optionSet.has(optId))
    const otherText = answer.otherText?.trim()

    if (otherKey) {
      if (selectedIds.length > 0) {
        content[question.id] =
          type === 'array' ? selectedIds : convertAcpScalar(selectedIds[0], type)
      }
      if (otherText) {
        content[otherKey] = otherText
      }
      continue
    }

    if (type === 'array') {
      const rawValues = resolveQuestionAnswerIds(question, answer)
      if (rawValues.length > 0) {
        content[question.id] = rawValues
      }
      continue
    }

    const rawValues = resolveQuestionAnswerIds(question, answer)
    if (rawValues.length === 0) continue
    content[question.id] = convertAcpScalar(rawValues[0], type)
  }
  return content
}

export function parseLocalAskUserQuestions(args: Record<string, unknown>): QuestionItem[] {
  const rawList = Array.isArray(args.questions)
    ? args.questions
    : typeof args.question === 'string'
      ? [args]
      : []
  const items: QuestionItem[] = []
  const seenIds = new Set<string>()
  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i]
    if (!raw || typeof raw !== 'object') continue
    const record = raw as Record<string, unknown>
    const questionText =
      typeof record.question === 'string' && record.question.trim()
        ? record.question.trim()
        : ''
    if (!questionText) continue
    const rawId = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : `q_${i}`
    const id = seenIds.has(rawId) ? `${rawId}_${i}` : rawId
    seenIds.add(id)
    const header =
      typeof record.header === 'string' && record.header.trim()
        ? record.header.trim()
        : undefined
    const options = normalizeOptions(record.options)
    items.push({
      id,
      ...(header ? { header } : {}),
      question: questionText,
      options,
      multiSelect: Boolean(record.multiSelect),
      allowOther: options.length === 0 ? true : record.allowOther !== false,
      required: record.required !== false,
    })
  }
  return items
}

export function formatLocalQuestionAnswers(
  questions: QuestionItem[],
  answers: Record<string, QuestionAnswer>,
): string {
  const lines = questions.map((question) => {
    const values = resolveQuestionAnswerValues(question, answers[question.id])
    const label = question.header ? `${question.header}: ${question.question}` : question.question
    return `- ${label}\n  Resposta: ${values.length > 0 ? values.join(', ') : '(sem resposta)'}`
  })
  return `Respostas do usuário:\n${lines.join('\n')}`
}

export function formatQuestionSummaryForLog(
  questions: QuestionItem[],
  answers: Record<string, QuestionAnswer>,
): string {
  const parts = questions
    .map((question) => {
      const values = resolveQuestionAnswerValues(question, answers[question.id])
      if (values.length === 0) return null
      const display = question.secret ? '••••••' : values.join(', ')
      const prefix = question.header || question.question
      return `${prefix}: ${display}`
    })
    .filter((line): line is string => line !== null)
  return parts.length > 0 ? `Pergunta respondida — ${parts.join(' · ')}` : 'Pergunta respondida'
}
