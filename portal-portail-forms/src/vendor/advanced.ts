import { readStructuredAnswer, readUploadAnswer } from './designer-fields.js'
import { z } from 'zod'
import { financialAnswerCount } from './financial.js'
import { compareDecimal, computedToken, getAnswer, isCalendarDate } from './values.js'
import type { AdvancedGroup, AdvancedQuestion, AdvancedSurvey, SurveyCondition } from './model.js'
import type { SurveyAnswers } from './answers.js'

export interface ListItem { id: string; value: string }
export interface TableRow { id: string; cells: Record<string, string> }
export interface ResolvedAdvancedGroup extends Omit<AdvancedGroup, 'groups'> {
  questionIds: string[]
  groups: ResolvedAdvancedGroup[]
  instanceId?: string
  instanceLabel?: string
}
export interface ResolvedAdvancedPage extends Omit<AdvancedSurvey['pages'][number], 'groups'> {
  groups: ResolvedAdvancedGroup[]
  activeQuestionIds: string[]
}
export const instanceKey = (id: string, path: string[]) => [id, ...path].join('@')
export const baseQuestionId = (key: string) => key.split('@', 1)[0]!
const rowId = z.string().regex(/^r_[a-zA-Z0-9_-]{1,40}$/)
const listItemSchema = z.object({ id: rowId, value: z.string().max(500) }).strict()
const tableRowSchema = z.object({ id: rowId, cells: z.record(z.string(), z.string().max(500)) }).strict()
export const parseList = (raw: string | undefined, max = 50): ListItem[] => {
  try {
    const result = z.array(listItemSchema).max(max).refine(rows => new Set(rows.map(row => row.id)).size === rows.length).safeParse(JSON.parse(raw ?? '[]'))
    return result.success ? result.data : []
  } catch { return [] }
}
export const parseTable = (raw: string | undefined, max = 100): TableRow[] => {
  try {
    const result = z.array(tableRowSchema).max(max).refine(rows => new Set(rows.map(row => row.id)).size === rows.length).safeParse(JSON.parse(raw ?? '[]'))
    return result.success ? result.data : []
  } catch { return [] }
}
/** Multiple choices retain stable option IDs, never display labels. */
export const parseChoices = (raw: string | undefined): string[] => {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    return Array.isArray(value) && value.length <= 50 && value.every(item => typeof item === 'string')
      && new Set(value).size === value.length ? value : []
  } catch { return [] }
}
export const tableTotalsMode = (question: { type: string; totals?: 'none' | 'rows' | 'columns' | 'both' }) => question.totals ?? 'none'
/** Decimal addition avoids floating-point rounding; invalid cells make the affected total unavailable. */
const sumCells = (cells: string[]): string | null => {
  const values = cells.filter(value => value.trim())
  if (values.some(value => !isDecimal(value))) return null
  const scale = Math.max(0, ...values.map(value => (value.split('.')[1] ?? '').length))
  const total = values.reduce((sum, value) => {
    const negative = value.startsWith('-')
    const [whole, fraction = ''] = value.replace(/^-/, '').split('.')
    const scaled = BigInt(`${whole || '0'}${fraction.padEnd(scale, '0')}`)
    return sum + (negative ? -scaled : scaled)
  }, BigInt(0))
  const negative = total < BigInt(0)
  const digits = (negative ? -total : total).toString().padStart(scale + 1, '0')
  const result = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/0+$/, '').replace(/\.$/, '') : digits
  return `${negative ? '-' : ''}${result}`
}
export const tableTotals = (question: { columns: { id: string; type: string }[] }, rows: TableRow[]) => {
  const columns = question.columns.filter(column => column.type === 'number')
  return { rows: Object.fromEntries(rows.map(row => [row.id, sumCells(columns.map(column => row.cells[column.id] ?? ''))])),
    columns: Object.fromEntries(columns.map(column => [column.id, sumCells(rows.map(row => row.cells[column.id] ?? ''))])) }
}
export const sourceKey = (id: string, path: string[], active: ReadonlySet<string>): string | undefined => {
  for (let length = path.length; length >= 0; length--) {
    const key = instanceKey(id, path.slice(0, length))
    if (active.has(key)) return key
  }
  return undefined
}
const valueFor = (question: AdvancedQuestion, key: string, answers: SurveyAnswers) => {
  if (question.type === 'checkboxes' || question.type === 'multiselect') return parseChoices(getAnswer(answers, key)).join(', ')
  if (question.type === 'table') return parseTable(getAnswer(answers, key), question.maxRows).length ? 'answered' : ''
  if (question.type === 'upload') return readUploadAnswer(getAnswer(answers, key))?.length ? 'answered' : ''
  if (question.type === 'address' || question.type === 'contact') {
    const answer = readStructuredAnswer(question.type, getAnswer(answers, key))
    return Object.values(answer ?? {}).some(value => value.trim()) ? 'answered' : ''
  }
  if (question.type === 'repeat') {
    const count = parseList(getAnswer(answers, key)).length
    return count ? String(count) : ''
  }
  if (question.type === 'list') return parseList(getAnswer(answers, key)).map((item) => item.value).join(', ')
  if (question.type === 'claim' || question.type === 'forecast') return financialAnswerCount(question, getAnswer(answers, key)) ? 'answered' : ''
  if (question.type === 'budget' || question.type === 'activities') {
    try { return JSON.parse(answers[key] ?? '{}').rows?.length ? 'answered' : '' } catch { return '' }
  }
  return getAnswer(answers, key)
}
type ComputedQuestion = Extract<AdvancedQuestion, { type: 'computed' }>
const interpolate = (question: ComputedQuestion, path: string[],
  answers: SurveyAnswers, active: ReadonlySet<string>, questions: Map<string, AdvancedQuestion>, mode: 'en' | 'fr' | 'condition') =>
  question.template[mode === 'condition' ? 'en' : mode].replace(computedToken, (_, id: string) => {
    if (!question.sourceIds.includes(id)) return ''
    const key = sourceKey(id, path, active)
    const source = questions.get(id)
    if (!key || !source) return ''
    if (mode === 'condition') return valueFor(source, key, answers)
    const raw = getAnswer(answers, key)
    if (source.type === 'select') return source.options.find(option => option.value === raw)?.label[mode] ?? ''
    if (source.type === 'checkboxes' || source.type === 'multiselect') {
      const selected = parseChoices(raw)
      return source.options.filter(option => selected.includes(option.value)).map(option => option.label[mode]).join(', ')
    }
    if (source.type === 'attestation') return raw === 'yes' ? mode === 'fr' ? 'Confirmé' : 'Confirmed' : ''
    return valueFor(source, key, answers)
  })

export const computedValue = (question: ComputedQuestion, path: string[], answers: SurveyAnswers,
  active: ReadonlySet<string>, questions: Map<string, AdvancedQuestion>, locale: 'en' | 'fr') =>
  interpolate(question, path, answers, active, questions, locale)

export const isDecimal = (value: string) => /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) && Number.isFinite(Number(value))

/** Conditions in a repeated group resolve against the nearest repeated instance. */
export const matchesAdvancedCondition = (condition: SurveyCondition, path: string[],
  answers: SurveyAnswers, active: ReadonlySet<string>, questions: Map<string, AdvancedQuestion>): boolean => {
  const results = condition.conditions.map((predicate) => {
    if ('conditions' in predicate) return matchesAdvancedCondition(predicate, path, answers, active, questions)
    const key = sourceKey(predicate.questionId, path, active)
    if (!key) return false
    const question = questions.get(predicate.questionId)
    const value = question?.type === 'computed'
      ? interpolate(question, path, answers, active, questions, 'condition')
      : question ? valueFor(question, key, answers) : ''
    if (predicate.operator === 'answered') return Boolean(value.trim())
    if (predicate.operator === 'notAnswered') return !value.trim()
    if (!value.trim()) return false
    switch (predicate.operator) {
      case 'equals': case 'notEquals': {
        const decimal = question?.type === 'number' || question?.type === 'currency'
        if (decimal && (!isDecimal(value) || !isDecimal(predicate.value))) return false
        const matches = decimal ? compareDecimal(value, predicate.value) === 0 : value === predicate.value
        return predicate.operator === 'equals' ? matches : !matches
      }
      case 'contains': return question?.type === 'checkboxes' || question?.type === 'multiselect' ? parseChoices(getAnswer(answers, key)).includes(predicate.value) : value.includes(predicate.value)
      case 'greaterThan': case 'lessThan': {
        const date = question?.type === 'date'
        if (![value, predicate.value].every(date ? isCalendarDate : isDecimal)) return false
        const order = date ? value.localeCompare(predicate.value) : compareDecimal(value, predicate.value)
        return predicate.operator === 'greaterThan' ? order > 0 : order < 0
      }
    }
  })
  return condition.match === 'all' ? results.every(Boolean) : results.some(Boolean)
}

export const resolveAdvancedSurvey = (definition: AdvancedSurvey, answers: SurveyAnswers) => {
  const questions = new Map(definition.questions.map((question) => [question.id, question]))
  const active = new Set<string>()
  const pages: ResolvedAdvancedPage[] = []
  const visible = (when: SurveyCondition | undefined, path: string[]) =>
    !when || matchesAdvancedCondition(when, path, answers, active, questions)
  const include = (ids: string[], path: string[]) => ids.flatMap((id) => {
    const question = questions.get(id)
    if (!question || !visible(question.visibleWhen, path)) return []
    const key = instanceKey(id, path)
    active.add(key)
    return [key]
  })
  const groups = (definitions: AdvancedGroup[], path: string[]): ResolvedAdvancedGroup[] =>
    definitions.flatMap((group) => {
      if (!visible(group.visibleWhen, path)) return []
      const entries = group.repeatFor ? (() => {
        const key = sourceKey(group.repeatFor!, path, active)
        const source = questions.get(group.repeatFor!)
        return key && source && (source.type === 'list' || source.type === 'repeat') ? parseList(getAnswer(answers, key), source.maxItems)
          .map((item, index) => ({ path: [...path, item.id], item: source.type === 'repeat' ? { ...item, value: String(index + 1) } : item })) : []
      })() : [{ path, item: undefined }]
      return entries.map(({ path: currentPath, item }) => ({ ...group,
        title: item ? { en: group.title.en.replaceAll('{{item}}', item.value),
          fr: group.title.fr.replaceAll('{{item}}', item.value) } : group.title,
        instanceId: item?.id, instanceLabel: item?.value,
        questionIds: include(group.questionIds, currentPath),
        groups: groups(group.groups, currentPath)
      }))
    })
  let ending: { en: string; fr: string } | undefined
  let index = 0
  while (index < definition.pages.length) {
    const page = definition.pages[index]!
    const questionIds = include(page.questionIds, [])
    const resolvedGroups = groups(page.groups, [])
    const allIds = (nested: ResolvedAdvancedGroup[]): string[] => nested.flatMap((group) =>
      [...group.questionIds, ...allIds(group.groups)])
    pages.push({ ...page, questionIds, groups: resolvedGroups,
      activeQuestionIds: [...questionIds, ...allIds(resolvedGroups)] })
    const target = page.branches.find((branch) => visible(branch.when, []))?.destination ?? page.next
    if (target?.kind === 'end') {
      ending = target.message
      break
    }
    const nextIndex = target?.kind === 'page'
      ? definition.pages.findIndex((candidate) => candidate.id === target.pageId) : index + 1
    if (nextIndex <= index) throw new Error('Invalid forward survey route')
    index = nextIndex
  }
  const retained: SurveyAnswers = Object.create(null)
  for (const key of active) {
    const question = questions.get(baseQuestionId(key))
    if (question?.type !== 'computed' && Object.hasOwn(answers, key)) retained[key] = answers[key]!
  }
  return { pages, questionIds: [...active], answers: retained, ...(ending ? { ending } : {}) }
}
