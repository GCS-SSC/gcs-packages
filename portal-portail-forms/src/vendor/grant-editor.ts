import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { calculateBudget, grantIssues, newActivityRow, newBudgetRow, readActivityAnswer, readBudgetAnswer, type ActivityRow, type BudgetRow, type GrantQuestion } from './grants.js'
import { activityFields, budgetFields, budgetTotals, fundingFields } from './grant-fields.js'
/** Host-controlled structured entry. No persistence, theme, or host translation dependency. */
export const useGrantElement = (options: {
  question: MaybeRefOrGetter<GrantQuestion>, value: MaybeRefOrGetter<string>, locale: MaybeRefOrGetter<'en' | 'fr'>,
  showErrors: MaybeRefOrGetter<boolean>, disabled: MaybeRefOrGetter<boolean>, createId: () => string, onChange: (value: string) => void
}) => {
  const question = computed(() => toValue(options.question))
  const rows = computed(() => question.value.type === 'budget'
    ? readBudgetAnswer(toValue(options.value))?.rows ?? [] : readActivityAnswer(toValue(options.value))?.rows ?? [])
  const issues = computed(() => toValue(options.showErrors) ? grantIssues(question.value, toValue(options.value)) : [])
  const error = (index: number, path: string) => issues.value.find(issue => issue.path === `rows.${index}.${path}`
    || issue.path === `rows.${index}.${path.replace(/\.(en|fr)$/, '')}`)?.code
  const isBudgetRow = (row: BudgetRow | ActivityRow): row is BudgetRow => 'costItemId' in row
  const isActivityRow = (row: BudgetRow | ActivityRow): row is ActivityRow => 'outcomeIds' in row
  const emit = (next: (BudgetRow | ActivityRow)[]) => {
    if (toValue(options.disabled)) return
    if (question.value.type === 'budget') {
      try { next = calculateBudget(question.value.config, next.filter(isBudgetRow)) }
      catch { next = next.map(row => 'costItemId' in row && question.value.type === 'budget'
        && question.value.config.costItems.find(item => item.id === row.costItemId)?.calculation.mode !== 'manual'
        ? { ...row, programFunding: '' } : row) }
    }
    options.onChange(JSON.stringify({ version: 1, rows: next }))
  }
  const add = () => {
    if (rows.value.length >= question.value.config.maxRows) return
    emit([...rows.value, question.value.type === 'budget' ? newBudgetRow(options.createId(), question.value.config) : newActivityRow(options.createId())])
  }
  const remove = (id: string) => emit(rows.value.filter(row => row.id !== id))
  const assign = (target: Record<string, unknown>, path: string, value: unknown) => {
    const parts = path.split('.')
    const [key, language] = parts
    if (!key) return
    const pair = target[key]
    if (language && pair && typeof pair === 'object') Reflect.set(pair, language, value)
    else target[key] = value
  }
  const change = (id: string, path: string, value: string) => {
    const next = structuredClone(rows.value)
    const row = next.find(item => item.id === id)
    if (!row) return
    const editableFields = fields(row)
    if (!editableFields.some(field => field.path === path && !field.readonly)) return
    assign(row, path, value)
    if (path === 'costItemId' && 'percentage' in row) { row.percentage = ''; row.programFunding = '' }
    emit(next)
  }
  const choose = (id: string, path: 'outcomeIds' | 'responsiblePartyIds', values: string[]) => {
    if (question.value.type !== 'activities') return
    const next = structuredClone(rows.value.filter(isActivityRow))
    const row = next.find(item => item.id === id)
    if (!row) return
    row[path] = values
    emit(next)
  }
  const addFunding = (id: string) => {
    if (question.value.type !== 'budget' || !question.value.config.fundingSubtypes.length) return
    const next = structuredClone(rows.value.filter(isBudgetRow))
    const row = next.find(item => item.id === id)
    if (!row || row.otherFunding.length >= 50) return
    row.otherFunding.push({ id: options.createId(), subtypeId: '', amount: '', description: { en: '', fr: '' } })
    emit(next)
  }
  const changeFunding = (id: string, fundingId: string, path: string, value: string) => {
    if (question.value.type !== 'budget') return
    const next = structuredClone(rows.value.filter(isBudgetRow))
    const source = next.find(item => item.id === id)?.otherFunding.find(item => item.id === fundingId)
    if (!source || !fundingFields(question.value.config, source, toValue(options.locale)).some(field => field.path === path)) return
    assign(source, path, value); emit(next)
  }
  const removeFunding = (id: string, fundingId: string) => {
    const next = structuredClone(rows.value.filter(isBudgetRow))
    const row = next.find(item => item.id === id)
    if (!row) return
    row.otherFunding = row.otherFunding.filter(item => item.id !== fundingId); emit(next)
  }
  const fields = (row: BudgetRow | ActivityRow) => question.value.type === 'budget' && isBudgetRow(row)
    ? budgetFields(question.value.config, row, toValue(options.locale))
    : question.value.type === 'activities' && isActivityRow(row) ? activityFields(question.value.config, row, toValue(options.locale)) : []
  const totals = computed(() => {
    if (question.value.type !== 'budget') return []
    try { return budgetTotals(question.value.config, rows.value.filter(isBudgetRow)) } catch { return [] }
  })
  const categoryTotals = computed(() => {
    if (question.value.type !== 'budget') return []
    try { return budgetTotals(question.value.config, rows.value.filter(isBudgetRow), 'category') } catch { return [] }
  })
  return { rows, issues, error, fields, totals, categoryTotals, add, remove, change, choose, addFunding, changeFunding, removeFunding }
}
