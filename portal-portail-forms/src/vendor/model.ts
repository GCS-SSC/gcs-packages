import { wordLimits } from '../words.js'
import { isDecimal } from './advanced.js'
import { validateFieldRules, validateUniqueReferences } from './field-rules.js'
import { budgetConfigSchema, activityConfigSchema } from './grants.js'
import { financialConfigSchema } from './financial.js'
import { z } from 'zod'
import { computedToken, isCalendarDate } from './values.js'
import { designerCurrencies, uploadSettings } from './designer-fields.js'
export const questionTypes = ['text', 'email', 'number', 'date', 'select'] as const
export const identifier = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
  .refine((value) => !['__proto__', 'constructor', 'prototype'].includes(value))
export const bilingualText = z
  .object({
    en: z.string().trim().min(1).max(200),
    fr: z.string().trim().min(1).max(200)
  })
  .strict()
const hint = z.object({ en: z.string().trim().min(1).max(1000), fr: z.string().trim().min(1).max(1000) }).strict()
export const attachmentPolicySchema = z.object({ enabled: z.boolean() }).strict()
export type AttachmentPolicy = z.infer<typeof attachmentPolicySchema>
export const bilingualDescription = z
  .object({
    en: z.string().trim().min(1).max(2000),
    fr: z.string().trim().min(1).max(2000)
  })
  .strict()
export const conditionOperators = [
  'equals',
  'notEquals',
  'contains',
  'greaterThan',
  'lessThan',
  'answered',
  'notAnswered'
] as const
const predicateSchema = z.discriminatedUnion('operator', [
  z
    .object({
      questionId: identifier,
      operator: z.enum(['equals', 'notEquals', 'contains', 'greaterThan', 'lessThan']),
      value: z.string().min(1).max(5000)
    })
    .strict(),
  z.object({ questionId: identifier, operator: z.enum(['answered', 'notAnswered']) }).strict()
])
export type SurveyPredicate = z.infer<typeof predicateSchema>
export type SurveyCondition = { match: 'all' | 'any'; conditions: (SurveyPredicate | SurveyCondition)[] }
export const maxConditionDepth = 3
function conditionGroupSchema(depth: number): z.ZodType<SurveyCondition> {
  const entry = depth < maxConditionDepth ? z.union([predicateSchema, conditionGroupSchema(depth + 1)]) : predicateSchema
  return z.object({ match: z.enum(['all', 'any']), conditions: z.array(entry).min(1).max(20) }).strict()
}
export const conditionSchema = conditionGroupSchema(1)
export function conditionPredicates(condition?: SurveyCondition): SurveyPredicate[] {
  return condition?.conditions.flatMap(entry => 'conditions' in entry ? conditionPredicates(entry) : [entry]) ?? []
}
export const comparisonOperators = ['equals', 'notEquals', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual'] as const
const bounds = { min: z.number().int().min(0).max(5000).optional(), max: z.number().int().min(0).max(5000).optional() }
const ruleMessageShape = { message: bilingualDescription.optional() }
const boundRule = <T extends 'length' | 'count'>(kind: T) => z.object({ kind: z.literal(kind), ...ruleMessageShape, ...bounds }).strict()
  .refine(value => value.min !== undefined || value.max !== undefined, 'Set at least one bound')
  .refine(value => value.min === undefined || value.max === undefined || value.min <= value.max, 'Minimum exceeds maximum')
export type FieldRule = (
  | { kind: 'compare'; operator: typeof comparisonOperators[number]; target:
    { kind: 'question'; questionId: string; offsetDays?: number } | { kind: 'today'; offsetDays?: number } |
    { kind: 'column'; columnId: string } | { kind: 'value'; value: string } }
  | { kind: 'length'; min?: number; max?: number }
  | { kind: 'count'; min?: number; max?: number }
  | { kind: 'precision'; decimalPlaces: number }
  | { kind: 'required'; when: SurveyCondition }
  | { kind: 'format'; format: 'url' | 'postalCode' | 'phone' | 'identifier' }
  | { kind: 'choice'; value: string }
  | { kind: 'group'; mode: 'atLeastOne' | 'exactlyOne' | 'all' | 'allOrNone'; questionIds: string[] }
  | { kind: 'unique'; columnIds?: string[]; questionIds?: string[] }
  | { kind: 'total'; columnIds: string[]; operator: 'equals' | 'lessThanOrEqual'; target:
    { kind: 'question'; questionId: string } | { kind: 'value'; value: string } }
) & { message?: z.infer<typeof bilingualDescription> }
export const fieldRuleSchema: z.ZodType<FieldRule> = z.discriminatedUnion('kind', [
  z.object({ ...ruleMessageShape, kind: z.literal('compare'), operator: z.enum(comparisonOperators), target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('question'), questionId: identifier, offsetDays: z.number().int().min(-36500).max(36500).optional() }).strict(),
    z.object({ kind: z.literal('today'), offsetDays: z.number().int().min(-36500).max(36500).optional() }).strict(),
    z.object({ kind: z.literal('column'), columnId: identifier }).strict(),
    z.object({ kind: z.literal('value'), value: z.string().min(1).max(5000) }).strict()
  ]) }).strict(),
  boundRule('length'), boundRule('count'),
  z.object({ ...ruleMessageShape, kind: z.literal('precision'), decimalPlaces: z.number().int().min(0).max(20) }).strict(),
  z.object({ ...ruleMessageShape, kind: z.literal('required'), when: conditionSchema }).strict(),
  z.object({ ...ruleMessageShape, kind: z.literal('format'), format: z.enum(['url', 'postalCode', 'phone', 'identifier']) }).strict(),
  z.object({ ...ruleMessageShape, kind: z.literal('choice'), value: identifier }).strict(),
  z.object({ ...ruleMessageShape, kind: z.literal('group'), mode: z.enum(['atLeastOne', 'exactlyOne', 'all', 'allOrNone']),
    questionIds: z.array(identifier).min(2).max(20).refine(ids => new Set(ids).size === ids.length, 'Group references must be unique') }).strict(),
  z.object({ ...ruleMessageShape, kind: z.literal('unique'), columnIds: z.array(identifier).min(1).max(20).optional(),
    questionIds: z.array(identifier).min(1).max(20).optional() }).strict(),
  z.object({ ...ruleMessageShape, kind: z.literal('total'), columnIds: z.array(identifier).min(1).max(20), operator: z.enum(['equals', 'lessThanOrEqual']),
    target: z.discriminatedUnion('kind', [z.object({ kind: z.literal('question'), questionId: identifier }).strict(),
      z.object({ kind: z.literal('value'), value: z.string().min(1).max(5000) }).strict()]) }).strict()
])
export const destinationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('page'), pageId: identifier }).strict(),
  z.object({ kind: z.literal('end'), message: bilingualDescription.optional() }).strict()
])
const advancedOption = z.object({ value: identifier, label: bilingualText }).strict()
const advancedBase = z.object({
  id: identifier, label: bilingualText, required: z.boolean(),
  hint: hint.optional(), visibleWhen: conditionSchema.optional()
}).strict()
const choiceOptions = z.array(advancedOption).min(1).max(50).refine(
  (values) => new Set(values.map((item) => item.value)).size === values.length,
  'Option values must be unique'
)
const tableColumn = z.object({
  id: identifier, label: bilingualText, type: z.enum(['text', 'number', 'date']), required: z.boolean()
}).strict()
export const computedSourceAllowed = (question: AdvancedQuestion) =>
  !['budget', 'activities', 'claim', 'forecast', 'address', 'contact', 'upload', 'computed', 'table'].includes(question.type)

const templateText = z.string().min(1).max(500)
export function calculationSegments(template: string) {
  const parts = []
  let offset = 0
  for (const match of template.matchAll(computedToken)) {
    parts.push({ before: template.slice(offset, match.index), sourceId: match[1]! })
    offset = match.index + match[0].length
  }
  return { parts, suffix: template.slice(offset) }
}

export const advancedQuestionSchema = z.discriminatedUnion('type', [
  advancedBase.extend({ type: z.literal('text'), wordLimit: z.number().int().min(1).max(wordLimits.text).optional(), maxLength: z.number().int().min(1).max(5000).default(500) }),
  advancedBase.extend({ type: z.literal('email') }),
  advancedBase.extend({ type: z.literal('number') }),
  advancedBase.extend({ type: z.literal('date') }),
  advancedBase.extend({ type: z.literal('select'), options: choiceOptions, presentation: z.enum(['dropdown', 'radio']).optional(),
    dependsOn: z.object({ questionId: identifier, optionsByValue: z.record(identifier, choiceOptions) }).strict().optional() }),
  advancedBase.extend({ type: z.literal('list'), maxItems: z.number().int().min(1).max(50).default(10) }),
  advancedBase.extend({ type: z.literal('repeat'), maxItems: z.number().int().min(1).max(50).default(10) }),
  advancedBase.extend({ type: z.literal('table'), maxRows: z.number().int().min(1).max(100).default(20),
    columns: z.array(tableColumn).min(1).max(20) }),
  advancedBase.extend({ type: z.literal('computed'), template: z.object({ en: templateText, fr: templateText }).strict(),
    sourceIds: z.array(identifier).min(1).max(20) }).refine(question => {
      const { en, fr } = question.template
      const english = calculationSegments(en).parts
      const french = calculationSegments(fr).parts
      const sources = new Set(english.map(part => part.sourceId))
      return !question.required && english.length === french.length
        && english.every((part, index) => part.sourceId === french[index]?.sourceId)
        && [en, fr].every(text => !/\{\{|\}\}/.test(text.replace(computedToken, '')))
        && sources.size === question.sourceIds.length && new Set(question.sourceIds).size === sources.size
        && question.sourceIds.every(id => sources.has(id))
    }, 'Computed text must be optional and reference exactly the selected sources')
])
export const grantQuestionSchema = z.discriminatedUnion('type', [
  advancedBase.extend({ type: z.literal('budget'), config: budgetConfigSchema }),
  advancedBase.extend({ type: z.literal('activities'), config: activityConfigSchema })
])
export const tableTotalsModes = ['none', 'rows', 'columns', 'both'] as const
const tableQuestionSchema = advancedQuestionSchema.options[7].extend({ totals: z.enum(tableTotalsModes).optional() })
const designerQuestionSchemas = [
  advancedBase.extend({ type: z.literal('currency'), currency: z.enum(designerCurrencies) }),
  advancedBase.extend({ type: z.literal('address') }),
  advancedBase.extend({ type: z.literal('contact') }),
  advancedBase.extend({ type: z.literal('attestation') }),
  advancedBase.extend({ type: z.literal('upload'), ...uploadSettings }),
] as const
export const extendedQuestionSchema = z.union([...designerQuestionSchemas, advancedQuestionSchema, tableQuestionSchema, advancedBase.extend({ type: z.literal('checkboxes'), options: choiceOptions }), advancedBase.extend({ type: z.literal('multiselect'), options: choiceOptions }), grantQuestionSchema, advancedBase.extend({ type: z.literal('textarea'), wordLimit: z.number().int().min(1).max(wordLimits.textarea).optional(), maxLength: z.number().int().min(1).max(5000).default(2000) })])
const ruleExtensions = { rules: z.array(fieldRuleSchema).min(1).max(20).optional() }
type ExtendedQuestion = z.infer<typeof extendedQuestionSchema>
export type RuleQuestion =
  | (Exclude<ExtendedQuestion, { type: 'table' | 'computed' }> & { rules?: FieldRule[] })
  | Extract<ExtendedQuestion, { type: 'computed' }>
  | (Omit<Extract<ExtendedQuestion, { type: 'table' }>, 'columns'> & { rules?: FieldRule[]; totals?: typeof tableTotalsModes[number];
    columns: (Extract<ExtendedQuestion, { type: 'table' }>['columns'][number] & { rules?: FieldRule[] })[] })
export const ruleQuestionSchema: z.ZodType<RuleQuestion> = z.union([
  ...designerQuestionSchemas.map(schema => schema.extend(ruleExtensions)),
  ...advancedQuestionSchema.options.filter(schema => schema !== advancedQuestionSchema.options[7] && schema !== advancedQuestionSchema.options[8]).map(schema => schema.extend(ruleExtensions)),
  advancedQuestionSchema.options[8], tableQuestionSchema.extend({ ...ruleExtensions, columns: z.array(tableColumn.extend(ruleExtensions)).min(1).max(20) }),
  advancedBase.extend({ type: z.literal('checkboxes'), options: choiceOptions, ...ruleExtensions }),
  advancedBase.extend({ type: z.literal('multiselect'), options: choiceOptions, ...ruleExtensions }),
  ...grantQuestionSchema.options.map(schema => schema.extend(ruleExtensions)),
  advancedBase.extend({ type: z.literal('textarea'), wordLimit: z.number().int().min(1).max(wordLimits.textarea).optional(), maxLength: z.number().int().min(1).max(5000).default(2000), ...ruleExtensions })
])
const claimQuestionSchema = advancedBase.extend({ type: z.literal('claim'), config: financialConfigSchema, ...ruleExtensions })
const forecastQuestionSchema = advancedBase.extend({ type: z.literal('forecast'), config: financialConfigSchema, ...ruleExtensions })
export type ClaimQuestion = z.infer<typeof claimQuestionSchema>
export type ForecastQuestion = z.infer<typeof forecastQuestionSchema>
export type AdvancedQuestion = RuleQuestion | ClaimQuestion | ForecastQuestion
export const questionSchema = z.union([ruleQuestionSchema, claimQuestionSchema, forecastQuestionSchema])
export interface AdvancedGroup {
  id: string
  title: z.infer<typeof bilingualText>
  description?: z.infer<typeof bilingualDescription>
  visibleWhen?: SurveyCondition
  repeatFor?: string
  questionIds: string[]
  groups: AdvancedGroup[]
}
export const advancedGroupSchema: z.ZodType<AdvancedGroup> = z.lazy(() => z.object({
  id: identifier, title: bilingualText, description: bilingualDescription.optional(),
  visibleWhen: conditionSchema.optional(), repeatFor: identifier.optional(),
  questionIds: z.array(identifier).max(50), groups: z.array(advancedGroupSchema).max(20)
}).strict())
export const advancedPageSchema = z.object({
  id: identifier, title: bilingualText, description: bilingualDescription.optional(),
  questionIds: z.array(identifier).max(50), groups: z.array(advancedGroupSchema).max(20),
  branches: z.array(z.object({ when: conditionSchema, destination: destinationSchema }).strict()).max(20),
  next: destinationSchema.optional()
}).strict()
const audienceIds = z.array(z.union([identifier, z.string().max(64).regex(/^[1-9][0-9]*$/)])).max(50).refine(ids => new Set(ids).size === ids.length).optional()
export const designedFormSettingsSchema = z.object({
  intro: bilingualDescription.optional(),
  privacy: bilingualDescription.optional(),
  confirmation: bilingualDescription.optional(),
  saveAndResume: z.boolean().optional(),
  opensOn: z.iso.date().optional(),
  closesOn: z.iso.date().optional(),
  audience: z.object({
    organizationIds: audienceIds,
    organizationTypeIds: audienceIds,
    programIds: audienceIds,
    streamIds: audienceIds,
    agreementStatus: z.enum(['active', 'inactive', 'none']).optional(),
    agreementOrganizationIds: audienceIds,
    agreementOrganizationTypeIds: audienceIds,
  }).strict().optional(),
}).strict()
export type DesignedFormSettings = z.infer<typeof designedFormSettingsSchema>
const surveyBase = z.object({
  schemaVersion: z.literal(6), attachments: attachmentPolicySchema.optional(), designer: designedFormSettingsSchema.optional(),
  submissionTitleQuestionId: identifier.optional(),
  title: bilingualText, description: bilingualDescription.optional(),
  questions: z.array(questionSchema).min(1).max(200),
  pages: z.array(advancedPageSchema).min(1).max(30)
}).strict()
export type SurveyDefinition = z.infer<typeof surveyBase>
export type AdvancedSurvey = SurveyDefinition
export type SurveyQuestion = AdvancedQuestion
export type SurveyPage = z.infer<typeof advancedPageSchema>
export type SurveyDestination = z.infer<typeof destinationSchema>
const validateAdvancedDefinition = (value: AdvancedSurvey, context: z.RefinementCtx) => {
  const fail = (message: string, path?: (string | number)[]) => context.addIssue({ code: 'custom', message, path })
  if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 240 * 1024) fail('Survey exceeds 240 KiB')
  const settings = value.designer
  if (settings?.opensOn && settings.closesOn && settings.opensOn > settings.closesOn)
    fail('Closing date must be on or after the opening date', ['designer', 'closesOn'])
  const used = new Set<string>()
  const questions = new Map(value.questions.map((question) => [question.id, question]))
  if (questions.size !== value.questions.length) fail('Question IDs must be unique')
  if (value.submissionTitleQuestionId && !questions.has(value.submissionTitleQuestionId))
    fail('Submission title must reference an existing question', ['submissionTitleQuestionId'])
  const placed = new Set<string>()
  const scopes = new Map<string, string[]>()
  const accessible = (id: string, scope: string[]) => {
    const source = scopes.get(id)
    return source && source.every((part, index) => scope[index] === part)
  }
  const checkCondition = (when: SurveyCondition | undefined, scope: string[]) => {
    for (const predicate of conditionPredicates(when)) {
      const question = questions.get(predicate.questionId)
      if (!question || !placed.has(predicate.questionId) || !accessible(predicate.questionId, scope)) {
        fail('Conditions must reference an earlier accessible question'); continue
      }
      if (['budget', 'activities', 'claim', 'forecast', 'address', 'contact', 'upload', 'table'].includes(question.type) && !['answered', 'notAnswered'].includes(predicate.operator))
        fail('Structured elements only support answered or unanswered conditions')
      const ordering = predicate.operator === 'greaterThan' || predicate.operator === 'lessThan'
      if (ordering || predicate.operator === 'equals' || predicate.operator === 'notEquals') {
        if (question.type === 'date') {
          if (!isCalendarDate(predicate.value)) fail('Date comparisons require a calendar date')
        } else if (ordering || question.type === 'number' || question.type === 'currency') {
          if (!['number', 'currency'].includes(question.type) || !isDecimal(predicate.value))
            fail('Numeric comparisons require a number or currency question and decimal value')
        }
      }
      if (predicate.operator === 'contains' && !['text', 'textarea', 'list', 'checkboxes', 'multiselect'].includes(question.type))
        fail('Contains requires a text or list question')
      if (question.type === 'checkboxes' || question.type === 'multiselect') {
        if (!['contains', 'answered', 'notAnswered'].includes(predicate.operator)) fail('Multiple choices support contains or answered conditions')
        if (predicate.operator === 'contains' && !question.options.some(option => option.value === predicate.value)) fail('Condition references an unknown choice')
      }
      if ((predicate.operator === 'equals' || predicate.operator === 'notEquals')
        && question.type === 'select' && !question.options.some((option) => option.value === predicate.value))
        fail('Condition references an unknown choice')
    }
  }
  const place = (ids: string[], scope: string[]) => {
    for (const id of ids) {
      if (!questions.has(id) || placed.has(id)) fail('Every question must be placed exactly once')
      const question = questions.get(id)
      if (question) {
        checkCondition(question.visibleWhen, scope)
        if ((question.type === 'claim' || question.type === 'forecast') && scope.length)
          context.addIssue({ code: 'custom', path: ['questions', value.questions.findIndex(item => item.id === question.id), 'type'],
            message: 'Financial fields cannot be repeated. Move this field outside the repeating group.', params: { reason: 'financialRepeat' } })
        validateFieldRules(question, value.questions.findIndex(item => item.id === question.id), scope, questions, placed, accessible, checkCondition, fail)
        if (question.type === 'select' && question.dependsOn) {
          const source = questions.get(question.dependsOn.questionId)
          if (!placed.has(question.dependsOn.questionId) || !accessible(question.dependsOn.questionId, scope)
            || source?.type !== 'select')
            fail('Dependent choices need an earlier select question')
          else for (const key of Object.keys(question.dependsOn.optionsByValue))
            if (!source.options.some((option) => option.value === key)) fail('Unknown dependent choice source')
          for (const choices of Object.values(question.dependsOn.optionsByValue))
            for (const choice of choices)
              if (!question.options.some((option) => option.value === choice.value))
                fail('Dependent choices must use this question’s options')
        }
        if (question.type === 'computed') for (const sourceId of question.sourceIds) {
          const source = questions.get(sourceId)
          if (!placed.has(sourceId) || !accessible(sourceId, scope) || !source || !computedSourceAllowed(source))
            fail('Computed fields need earlier accessible source questions')
        }
        placed.add(id)
        scopes.set(id, scope)
      }
    }
  }
  const visit = (groups: AdvancedGroup[], depth: number, ancestors: string[]) => {
    if (depth > 64) { fail('Groups exceed maximum nesting depth'); return }
    for (const group of groups) {
      if (used.has(group.id)) fail(`Duplicate ID: ${group.id}`)
      used.add(group.id)
      checkCondition(group.visibleWhen, ancestors)
      if (group.repeatFor && (!placed.has(group.repeatFor) || !accessible(group.repeatFor, ancestors)
        || !['list', 'repeat'].includes(questions.get(group.repeatFor)?.type ?? '')))
        fail('Repeat source must be an earlier list or repeat question')
      if (group.repeatFor && ancestors.includes(group.repeatFor)) fail('Repeat source cannot be reused in its own ancestry')
      place(group.questionIds, group.repeatFor ? [...ancestors, group.repeatFor] : ancestors)
      visit(group.groups, depth + 1, group.repeatFor ? [...ancestors, group.repeatFor] : ancestors)
    }
  }
  value.questions.forEach((question) => used.add(question.id))
  value.pages.forEach((page, index) => {
    if (used.has(page.id)) fail(`Duplicate ID: ${page.id}`)
    used.add(page.id)
    place(page.questionIds, [])
    visit(page.groups, 1, [])
    for (const branch of page.branches) checkCondition(branch.when, [])
    for (const target of [...page.branches.map((branch) => branch.destination), page.next])
      if (target?.kind === 'page' && value.pages.findIndex((item) => item.id === target.pageId) <= index)
        fail('Branches must target a later existing page')
  })
  if (placed.size !== questions.size) fail('Every question must be placed exactly once')
  validateUniqueReferences(value.questions, scopes, fail)
  for (const question of value.questions) if (question.type === 'table' &&
    new Set(question.columns.map((column) => column.id)).size !== question.columns.length)
    fail('Table column IDs must be unique')
}
export const surveySchema = surveyBase.superRefine(validateAdvancedDefinition)
export const surveyV6Schema = surveySchema
export const designerSurveySchema = surveySchema

/** A solicitation title must be present on every possible route through the form. */
export const solicitationSurveySchema = surveySchema.superRefine((survey, context) => {
  const id = survey.submissionTitleQuestionId
  const question = survey.questions.find(item => item.id === id)
  const invalid = () => context.addIssue({ code: 'custom', path: ['submissionTitleQuestionId'],
    message: 'Select a required short answer that is always visible and reached on every route.' })
  if (!question || question.type !== 'text' || !question.required || question.visibleWhen) {
    invalid(); return
  }
  const contains = (groups: AdvancedGroup[], conditional = false): boolean => groups.some(group => {
    const hidden = conditional || Boolean(group.visibleWhen || group.repeatFor)
    return (group.questionIds.includes(id!) && !hidden) || contains(group.groups, hidden)
  })
  const titlePage = survey.pages.findIndex(page => page.questionIds.includes(id!) || contains(page.groups))
  if (titlePage < 0) { invalid(); return }
  const visited = new Map<number, boolean>()
  const canSkip = (index: number): boolean => {
    if (index === titlePage) return false
    const page = survey.pages[index]
    if (!page) return true
    const cached = visited.get(index)
    if (cached !== undefined) return cached
    const destinations = [...page.branches.map(branch => branch.destination), page.next]
    const skips = destinations.some(destination => {
      if (!destination) return canSkip(index + 1)
      if (destination.kind === 'end') return true
      const next = survey.pages.findIndex(item => item.id === destination.pageId)
      return next <= index || canSkip(next)
    })
    visited.set(index, skips)
    return skips
  }
  if (canSkip(0)) invalid()
})

export const submissionTitle = (definition: SurveyDefinition, answers: Record<string, string>): string | null => {
  const value = definition.submissionTitleQuestionId && answers[definition.submissionTitleQuestionId]?.trim()
  return value || null
}
