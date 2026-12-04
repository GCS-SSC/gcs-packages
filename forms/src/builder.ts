import { z } from 'zod'
import { conditionPredicates, designerSurveySchema, emptyFinancialConfig, financialConfigurationReady } from './vendor/index'
import type { AdvancedGroup, FinancialConfig, SurveyDefinition, SurveyQuestion } from './vendor/index'

export const fieldKinds = ['text', 'textarea', 'select', 'multiselect', 'checkboxes', 'date', 'currency', 'address', 'contact', 'attestation', 'upload', 'repeat', 'claim', 'forecast'] as const
export type FieldKind = typeof fieldKinds[number]
export const maximumFields = 50
const fieldKindSchema = z.enum(fieldKinds)

export type DefinitionIssue = { path: (string | number)[]; code: 'schema' | 'financial' | 'identity' | 'limit'; message: string }
export type DefinitionResult = { kind: 'valid'; definition: SurveyDefinition } | { kind: 'invalid'; issues: DefinitionIssue[] }

const text = (en: string, fr: string) => ({ en, fr })
const clone = <T>(value: T): T => structuredClone(value)
const issue = (path: (string | number)[], code: DefinitionIssue['code'], message: string): DefinitionIssue => ({ path, code, message })

function sourceMatches(config: FinancialConfig, financialSource: FinancialConfig): boolean {
  if (config.currency !== financialSource.currency || config.agreementValue !== financialSource.agreementValue
    || config.alreadyClaimed !== financialSource.alreadyClaimed || config.asOf !== financialSource.asOf
    || config.periodStart !== financialSource.periodStart) return false
  return config.categories.every(category => {
    const sourceCategory = financialSource.categories.find(value => value.id === category.id)
    return sourceCategory && category.label.en === sourceCategory.label.en && category.label.fr === sourceCategory.label.fr
      && category.subsections.every(subsection => {
        const sourceSubsection = sourceCategory.subsections.find(value => value.id === subsection.id)
        return sourceSubsection && subsection.label.en === sourceSubsection.label.en && subsection.label.fr === sourceSubsection.label.fr
          && subsection.allocatedAmount === sourceSubsection.allocatedAmount && subsection.alreadyClaimed === sourceSubsection.alreadyClaimed
          && !subsection.lineItems?.length
      })
  })
}

export function validateDefinition(input: unknown, financialSource?: FinancialConfig): DefinitionResult {
  const parsed = designerSurveySchema.safeParse(input)
  if (!parsed.success) return { kind: 'invalid', issues: parsed.error.issues.map(value => issue(
    value.path.filter((part): part is string | number => typeof part === 'string' || typeof part === 'number'), 'schema', value.message,
  )) }
  const definition = parsed.data
  const issues: DefinitionIssue[] = []
  if (questionSequence(definition).some(sequence => !Number.isSafeInteger(sequence) || sequence >= Number.MAX_SAFE_INTEGER))
    issues.push(issue(['questions'], 'identity', 'Question IDs exceed the available local sequence.'))
  if (definition.questions.length > maximumFields) issues.push(issue(['questions'], 'limit', `This demo supports at most ${maximumFields} fields.`))
  const groups = definition.pages.flatMap(page => page.groups)
  definition.pages.forEach((page, pageIndex) => {
    page.groups.forEach((group, index) => {
      if (group.repeatFor && (!group.questionIds.length || group.groups.length))
        issues.push(issue(['pages', pageIndex, 'groups', index], 'schema', 'Keep at least one field and no subsections in a repeating group.'))
    })
  })
  definition.questions.forEach((question, index) => {
    if (!fieldKindSchema.safeParse(question.type).success || question.type === 'select' && question.dependsOn)
      issues.push(issue(['questions', index], 'schema', 'This field configuration is outside the supported demo catalogue.'))
    if (question.type === 'repeat' && (groups.filter(group => group.repeatFor === question.id).length !== 1
      || !definition.pages.some(page => page.questionIds.includes(question.id))))
      issues.push(issue(['questions', index], 'schema', 'Every repeat field requires one top-level repeating group.'))
    if (question.type === 'claim' || question.type === 'forecast') {
      if (!financialConfigurationReady(question)) issues.push(issue(['questions', index, 'config'], 'financial', 'Choose at least one complete budget combination.'))
      if (financialSource && !sourceMatches(question.config, financialSource)) issues.push(issue(['questions', index, 'config'], 'financial', 'Keep the captured GCS financial source values unchanged.'))
    }
  })
  return issues.length ? { kind: 'invalid', issues } : { kind: 'valid', definition }
}

export const questionSequence = (definition: SurveyDefinition): number[] => definition.questions.flatMap(question => {
  const match = /^q_(\d+)$/.exec(question.id)
  return match?.[1] ? [Number(match[1])] : []
})

export function createFormDefinition(): SurveyDefinition {
  const title = text('Untitled form', 'Formulaire sans titre')
  return {
    schemaVersion: 6, title, designer: {},
    questions: [{ id: 'q_1', type: 'text', label: text('New question', 'Nouvelle question'), required: false, maxLength: 200 }],
    pages: [{ id: 'details', title: clone(title), questionIds: ['q_1'], groups: [], branches: [] }],
  }
}

export function addFormField({ definition, nextQuestionSequence, type, financialConfig, makeQuestionId }: { financialConfig?: FinancialConfig; makeQuestionId?: () => string; definition: SurveyDefinition; nextQuestionSequence: number; type: FieldKind }): { definition: SurveyDefinition; questionId: string; nextQuestionSequence: number } {
  const value = clone(definition)
  const count = type === 'repeat' ? 2 : 1
  if (value.questions.length + count > maximumFields) throw new RangeError('The local form has reached its field limit.')
  let sequence = nextQuestionSequence
  const used = new Set(value.questions.map(question => question.id))
  const nextId = () => {
    let id = makeQuestionId?.() ?? `q_${sequence++}`
    while (used.has(id)) id = makeQuestionId?.() ?? `q_${sequence++}`
    used.add(id)
    return id
  }
  const id = nextId()
  const base = { id, label: text('New question', 'Nouvelle question'), required: false }
  let question: SurveyQuestion
  switch (type) {
    case 'text': question = { ...base, type, maxLength: 200 }; break
    case 'textarea': question = { ...base, type, maxLength: 2000 }; break
    case 'date': case 'address': case 'contact': case 'attestation': case 'upload':
      question = { ...base, type }; break
    case 'currency': question = { ...base, type, currency: 'CAD' }; break
    case 'multiselect': case 'checkboxes': case 'select': question = { ...base, type, ...(type === 'select' ? { presentation: 'dropdown' as const } : {}), options: [{ value: 'yes', label: text('Yes', 'Oui') }, { value: 'no', label: text('No', 'Non') }] }; break
    case 'repeat': {
      question = { ...base, type, maxItems: 3 }
      const childId = nextId()
      value.questions.push({ id: childId, type: 'text', label: text('Entry name', 'Nom de l’entrée'), required: true, maxLength: 200 })
      value.pages = value.pages.map((page, index) => index ? page : { ...page, groups: [...page.groups, {
        id: `group_${id}`, title: text('Entry {{item}}', 'Entrée {{item}}'), repeatFor: id, questionIds: [childId], groups: [],
      }] })
      break
    }
    case 'claim': case 'forecast': question = { ...base, type, config: financialConfig ? clone(financialConfig) : { ...emptyFinancialConfig(), cadence: 'monthly', balanceEnforcement: 'mandatory' } }; break
    default: { const exhaustive: never = type; throw new Error(`Unsupported field kind: ${exhaustive}`) }
  }
  value.questions.push(question)
  value.pages = value.pages.map((page, index) => index ? page : { ...page, questionIds: [...page.questionIds, id] })
  return { definition: orderFields(value), questionId: id, nextQuestionSequence: sequence }
}

export const nestedGroups = (groups: AdvancedGroup[]): AdvancedGroup[] => groups.flatMap(group => [group, ...nestedGroups(group.groups)])
function orderFields(definition: SurveyDefinition): SurveyDefinition {
  const order = definition.pages.flatMap(page => [...page.questionIds, ...nestedGroups(page.groups).flatMap(group => group.questionIds)])
  definition.questions.sort((left, right) => order.indexOf(left.id) - order.indexOf(right.id))
  return definition
}

export function moveFormField({ definition, questionId, direction }: { definition: SurveyDefinition; questionId: string; direction: 'up' | 'down' }): SurveyDefinition {
  const value = clone(definition)
  const containers = value.pages.flatMap(page => [page.questionIds, ...nestedGroups(page.groups).map(group => group.questionIds)])
  const container = containers.find(ids => ids.includes(questionId))
  if (!container) return value
  const index = container.indexOf(questionId)
  const target = index + (direction === 'up' ? -1 : 1)
  const previous = container[index]
  const next = container[target]
  if (previous === undefined || next === undefined) return value
  container[index] = next
  container[target] = previous
  return orderFields(value)
}

export function removeFormField({ definition, questionId }: { definition: SurveyDefinition; questionId: string }): { kind: 'removed'; definition: SurveyDefinition } | { kind: 'referenced'; questionIds: string[] } | { kind: 'lastField' } {
  const removed = new Set([questionId])
  const groups = definition.pages.flatMap(page => nestedGroups(page.groups))
  groups.filter(group => group.repeatFor === questionId).forEach(group => {
    for (const child of [group, ...nestedGroups(group.groups)]) child.questionIds.forEach(id => removed.add(id))
  })
  const dependents = definition.questions.filter(question => !removed.has(question.id)
    && conditionPredicates(question.visibleWhen).some(predicate => removed.has(predicate.questionId)))
  const structuralReference = definition.pages.some(page => page.branches.some(branch => conditionPredicates(branch.when).some(predicate => removed.has(predicate.questionId))))
    || groups.some(group => conditionPredicates(group.visibleWhen).some(predicate => removed.has(predicate.questionId)))
  if (structuralReference) return { kind: 'referenced', questionIds: [questionId] }
  if (dependents.length) return { kind: 'referenced', questionIds: dependents.map(question => question.id) }
  if (groups.some(group => group.questionIds.includes(questionId) && group.questionIds.length === 1
    && group.repeatFor && !removed.has(group.repeatFor))) return { kind: 'lastField' }
  if (definition.questions.every(question => removed.has(question.id))) return { kind: 'lastField' }
  const value = clone(definition)
  value.questions = value.questions.filter(question => !removed.has(question.id))
  const retainGroups = (items: AdvancedGroup[]): AdvancedGroup[] => items.filter(group => !group.repeatFor || !removed.has(group.repeatFor))
    .map(group => ({ ...group, questionIds: group.questionIds.filter(id => !removed.has(id)), groups: retainGroups(group.groups) }))
  value.pages = value.pages.map(page => ({ ...page, questionIds: page.questionIds.filter(id => !removed.has(id)), groups: retainGroups(page.groups) }))
  if (designerSurveySchema.safeParse(definition).success && !designerSurveySchema.safeParse(value).success)
    return { kind: 'referenced', questionIds: [questionId] }
  return { kind: 'removed', definition: value }
}
