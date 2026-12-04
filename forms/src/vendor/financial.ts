import { z } from 'zod'
import { moneyDraftFits } from '../money.js'
import { moneyCents, centsText } from './grants.js'
import { isCalendarDate } from './values.js'

const identifier = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
  .refine(value => !['__proto__', 'constructor', 'prototype'].includes(value))
const label = z.object({ en: z.string().trim().min(1).max(255), fr: z.string().trim().min(1).max(255) }).strict()
export const financialMoneySchema = z.string().refine(value => {
  try { return moneyCents(value) >= 0n } catch { return false }
}, 'Enter a nonnegative amount with at most two decimal places')
const unique = <T extends { id: string }>(values: T[]) => new Set(values.map(value => value.id)).size === values.length
const subsection = z.object({ id: identifier, label, allocatedAmount: financialMoneySchema, alreadyClaimed: financialMoneySchema, lineItems: z.array(z.object({id: identifier, label}).strict()).max(200).refine(unique, 'Line item IDs must be unique').optional() }).strict()
const category = z.object({ id: identifier, label, subsections: z.array(subsection).max(200).refine(unique, 'Subsection IDs must be unique within each category') }).strict()
export const financialConfigSchema = z.object({
  allowNegative: z.boolean().optional(),
  balanceEnforcement: z.enum(['mandatory', 'advisory']).optional(),
  cadence: z.enum(['monthly', 'quarterly']).optional(),
  currency: z.enum(['CAD', 'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'NZD']),
  agreementValue: financialMoneySchema,
  alreadyClaimed: financialMoneySchema,
  asOf: z.iso.datetime(),
  periodStart: z.string().regex(/^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/)
    .refine(value => Number(value.slice(0, 4)) < 9999 || value.endsWith('-01'), 'Fiscal period must end within year 9999'),
  categories: z.array(category).max(100).refine(unique, 'Category IDs must be unique')
}).strict().superRefine((config, context) => {
  if (config.categories.reduce((count, item) => count + item.subsections.length, 0) > 200)
    context.addIssue({ code: 'custom', path: ['categories'], message: 'At most 200 category/subsection combinations are allowed' })

})
export type FinancialConfig = z.infer<typeof financialConfigSchema>
export type FinancialQuestion = { type: 'claim' | 'forecast'; required: boolean; config: FinancialConfig }
export const emptyFinancialConfig = (): FinancialConfig => {
  const now = new Date()
  const year = now.getUTCMonth() < 3 ? now.getUTCFullYear() - 1 : now.getUTCFullYear()
  return { currency: 'CAD', agreementValue: '0.00', alreadyClaimed: '0.00', asOf: now.toISOString(), periodStart: `${year}-04`, categories: [] }
}
export const financialAnswerMaxBytes = 240 * 1024
const answerFits = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength <= financialAnswerMaxBytes
const rawFits = (raw: string) => new TextEncoder().encode(raw).byteLength <= financialAnswerMaxBytes
const answerAmount = z.string().refine(value => moneyDraftFits(value, 30))
export const financialAnswerCents = (value: string): bigint => moneyCents(value.replace(',', '.'))
const answerChoice = z.string().max(64)
const rowId = z.string().regex(/^r_[a-zA-Z0-9_-]{1,40}$/)
const claimAnswerShape = z.object({
  version: z.literal(1), periodStart: z.number().int().min(0).max(11), periodEnd: z.number().int().min(0).max(11), isFinal: z.boolean(),
  rows: z.array(z.object({ id: rowId, categoryId: answerChoice, subsectionId: answerChoice, description: z.string().max(2000), lineItemId: answerChoice.optional(), claimDate: z.string().max(10).optional(), amount: answerAmount }).strict()).max(200).refine(unique, 'Claim row IDs must be unique')
}).strict()
export const claimAnswerSchema = claimAnswerShape.refine(answerFits, 'Financial response exceeds 240 KiB')
const forecastAnswerShape = z.object({
  version: z.literal(1),
  rows: z.array(z.object({ categoryId: answerChoice, subsectionId: answerChoice, amounts: z.array(answerAmount).min(4).max(12) }).strict()).max(200)
    .refine(rows => new Set(rows.map(row => `${row.categoryId}:${row.subsectionId}`)).size === rows.length, 'Forecast combinations must be unique')
}).strict()
export const forecastAnswerSchema = forecastAnswerShape.refine(answerFits, 'Financial response exceeds 240 KiB')
export type ClaimAnswer = z.infer<typeof claimAnswerSchema>
export type ClaimRow = ClaimAnswer['rows'][number]
export type ForecastAnswer = z.infer<typeof forecastAnswerSchema>
export type ForecastRow = ForecastAnswer['rows'][number]
export const emptyClaimAnswer = (): ClaimAnswer => ({ version: 1, periodStart: 0, periodEnd: 11, isFinal: false, rows: [] })
export const emptyForecastAnswer = (config: FinancialConfig): ForecastAnswer => ({ version: 1,
  rows: config.categories.flatMap(item => item.subsections.map(entry => ({ categoryId: item.id, subsectionId: entry.id, amounts: Array.from({ length: config.cadence === 'quarterly' ? 4 : 12 }, () => '') }))) })
export const readClaimAnswer = (raw: string): ClaimAnswer | null => {
  try { return claimAnswerShape.parse(JSON.parse(raw)) } catch { return null }
}
export const readForecastAnswer = (raw: string): ForecastAnswer | null => {
  try { return forecastAnswerShape.parse(JSON.parse(raw)) } catch { return null }
}
export type FinancialIssue = { path: string; code: 'required' | 'choice' | 'money' | 'negative' | 'period' | 'structure' | 'size' | 'date' }
  | { path: string; code: 'overAgreement' | 'overSubsection'; limit: string }
export const financialConfigurationReady = (question: FinancialQuestion): boolean => {
  const parsed = financialConfigSchema.safeParse(question.config)
  return parsed.success && parsed.data.categories.length > 0 &&
    parsed.data.categories.every(item => item.subsections.length > 0)
}
export const financialPeriods = (config: FinancialConfig): string[] => {
  const [year, month] = config.periodStart.split('-').map(Number)
  return Array.from({ length: config.cadence === 'quarterly' ? 4 : 12 }, (_, index) => {
    const date = new Date(Date.UTC(year!, month! - 1 + index * (config.cadence === 'quarterly' ? 3 : 1), 1))
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
  })
}

/** Counts entered financial rows, not an untouched serialized forecast grid. */
export const financialAnswerCount = (question: FinancialQuestion, raw: string): number => {
  if (question.type === 'claim') return readClaimAnswer(raw)?.rows.filter(row => row.amount.trim() || row.description.trim()).length ?? 0
  return readForecastAnswer(raw)?.rows.filter(row => row.amounts.some(amount => amount.trim())).length ?? 0
}
const evaluateFinancialIssues = (question: FinancialQuestion, raw: string, mode: 'draft' | 'submit' = 'submit'): FinancialIssue[] => {
  const issues: FinancialIssue[] = []
  if (!rawFits(raw)) return [{ path: '', code: 'size' }]
  if (!raw.trim()) return mode === 'submit' && question.required ? [{ path: '', code: 'required' }] : []
  const answer = question.type === 'claim' ? readClaimAnswer(raw) : readForecastAnswer(raw)
  if (!answer) return [{ path: '', code: 'structure' }]
  const entered = financialAnswerCount(question, raw) > 0
  if (!entered && !question.required && !answer.rows.length) return []
  if (mode === 'submit' && question.required && !answer.rows.length) issues.push({ path: '', code: 'required' })
  if ('periodEnd' in answer && answer.periodEnd < answer.periodStart) issues.push({ path: 'periodEnd', code: 'period' })
  const totals = new Map<string, { cents: bigint; paths: string[]; remaining: bigint }>()
  let overall = 0n
  const amountPaths: string[] = []
  const seen = new Set<string>()
  const required = mode === 'submit' && (question.required || entered || question.type === 'claim' && answer.rows.length > 0)
  answer.rows.forEach((row, rowIndex) => {
    const path = `rows.${rowIndex}`
    const categoryConfig = question.config.categories.find(item => item.id === row.categoryId)
    const subsectionConfig = categoryConfig?.subsections.find(item => item.id === row.subsectionId)
    if (!row.categoryId) { if (required) issues.push({ path: `${path}.categoryId`, code: 'required' }) }
    else if (!categoryConfig) issues.push({ path: `${path}.categoryId`, code: 'choice' })
    if (!row.subsectionId) { if (required) issues.push({ path: `${path}.subsectionId`, code: 'required' }) }
    else if (!subsectionConfig) issues.push({ path: `${path}.subsectionId`, code: 'choice' })
    if ('amount' in row && subsectionConfig?.lineItems?.length) {
      if (!row.lineItemId) { if (required) issues.push({path: `${path}.lineItemId`, code: 'required'}) }
      else if (!subsectionConfig.lineItems.some(item => item.id === row.lineItemId)) issues.push({path: `${path}.lineItemId`, code: 'choice'})
    } else if ('lineItemId' in row && row.lineItemId) issues.push({path: `${path}.lineItemId`, code: 'choice'})
    if ('claimDate' in row && row.claimDate && !isCalendarDate(row.claimDate)) issues.push({path: `${path}.claimDate`, code: 'date'})
    const key = `${row.categoryId}:${row.subsectionId}`
    seen.add(key)
    if ('description' in row && mode === 'submit' && !row.description.trim()) issues.push({ path: `${path}.description`, code: 'required' })
    if ('amounts' in row && row.amounts.length !== (question.config.cadence === 'quarterly' ? 4 : 12))
      issues.push({ path: `${path}.amounts`, code: 'structure' })
    const amounts = 'amount' in row ? [{ value: row.amount, path: `${path}.amount` }]
      : row.amounts.map((value, month) => ({ value, path: `${path}.amounts.${month}` }))
    for (const amount of amounts) {
      if (!amount.value) { if (required) issues.push({ path: amount.path, code: 'required' }); continue }
      let cents: bigint
      try { cents = financialAnswerCents(amount.value) } catch { issues.push({ path: amount.path, code: 'money' }); continue }
      if (cents < 0n && !question.config.allowNegative) { issues.push({ path: amount.path, code: 'negative' }); continue }
      overall += cents
      amountPaths.push(amount.path)
      if (subsectionConfig) {
        const previous = totals.get(key)
        totals.set(key, { cents: (previous?.cents ?? 0n) + cents, paths: [...previous?.paths ?? [], amount.path],
          remaining: moneyCents(subsectionConfig.allocatedAmount) - moneyCents(subsectionConfig.alreadyClaimed) })
      }
    }
  })
  if (question.type === 'forecast' && required) {
    for (const item of question.config.categories) for (const entry of item.subsections)
      if (!seen.has(`${item.id}:${entry.id}`)) issues.push({ path: '', code: 'required' })
  }
  const agreementRemaining = moneyCents(question.config.agreementValue) - moneyCents(question.config.alreadyClaimed)
  if (overall > agreementRemaining) for (const path of amountPaths)
    issues.push({ path, code: 'overAgreement', limit: centsText(agreementRemaining) })
  for (const total of totals.values()) if (total.cents > total.remaining) for (const path of total.paths)
    issues.push({ path, code: 'overSubsection', limit: centsText(total.remaining) })
  return issues
}
const isBalanceIssue = (issue: FinancialIssue) => issue.code === 'overAgreement' || issue.code === 'overSubsection'
export const financialIssues = (question: FinancialQuestion, raw: string, mode: 'draft' | 'submit' = 'submit'): FinancialIssue[] =>
  evaluateFinancialIssues(question, raw, mode).filter(issue => question.config.balanceEnforcement !== 'advisory' || !isBalanceIssue(issue))
export const financialAdvisories = (question: FinancialQuestion, raw: string): FinancialIssue[] =>
  question.config.balanceEnforcement === 'advisory' ? evaluateFinancialIssues(question, raw).filter(isBalanceIssue) : []

export const financialMessage = (issue: FinancialIssue, locale: 'en' | 'fr' = 'en', displayLimit?: string): string => {
  const messages = locale === 'fr' ? {
    date: 'Saisissez une date valide.',
    size: 'Cette réponse financière est trop longue. Réduisez le nombre ou la longueur des entrées.',
    required: 'Renseignez cette valeur.', choice: 'Choisissez une catégorie et une sous-section autorisées.',
    money: 'Saisissez un montant avec au plus deux décimales.', negative: 'Le montant doit être positif ou nul.',
    period: 'La fin de la période doit suivre son début ou être identique.', structure: 'La réponse financière est invalide.',
    overAgreement: 'Le total saisi ne peut pas dépasser le solde disponible : {limit}.',
    overSubsection: 'Le total de cette sous-section ne peut pas dépasser son solde : {limit}.'
  } : {
    date: 'Enter a valid date.',
    size: 'This financial response is too long. Reduce the number or length of entries.',
    required: 'Complete this value.', choice: 'Choose an allowed category and subsection.',
    money: 'Enter an amount with at most two decimal places.', negative: 'Enter zero or a positive amount.',
    period: 'The period end must be on or after its start.', structure: 'The financial response is invalid.',
    overAgreement: 'The entered total cannot exceed the available balance: {limit}.',
    overSubsection: 'The combined subsection amount cannot exceed its remaining amount: {limit}.'
  }
  return messages[issue.code].replace('{limit}', 'limit' in issue ? displayLimit ?? issue.limit : '')
}
