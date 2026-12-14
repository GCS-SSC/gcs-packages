import { expect, test } from 'bun:test'
import {
  addFormField, applicationQuestionSchema, computedValue, createFormDefinition, exportDefinitionJson, fieldKinds,
  importDefinitionJson, newActivityRow, newBudgetRow, validateDefinition, validateSurveyAnswers,
} from '@gcs-ssc-portal-portail/forms'

const kinds = ['email', 'number', 'table', 'activities', 'budget', 'computed'] as const

test('authors can export, import and answer the extended catalogue', () => {
  let definition = createFormDefinition()
  for (const type of kinds) {
    expect(fieldKinds).toContain(type)
    definition = addFormField({ definition, nextQuestionSequence: 2, type }).definition
    expect(applicationQuestionSchema.safeParse(definition.questions.at(-1)).success).toBe(true)
  }
  const budget = definition.questions.find(question => question.type === 'budget')
  if (!budget) throw new Error('Missing budget')
  const exported = exportDefinitionJson(definition)
  if (exported.kind !== 'exported') throw new Error(JSON.stringify(exported))
  expect(importDefinitionJson(exported.json)).toEqual({ kind: 'valid', definition })
  const pair = { en: 'Workshop', fr: '' }
  const answers = {
    q_2: 'staff@example.org', q_3: '-1.25', q_4: JSON.stringify([{ id: 'r_1', cells: { column_1: 'Workshop' } }]),
    q_5: JSON.stringify({ version: 1, rows: [{ ...newActivityRow('r_1'), name: pair, description: pair,
      expectedResults: pair, startDate: '2026-04-01', endDate: '2026-04-02' }] }),
    q_6: JSON.stringify({ version: 1, rows: [{ ...newBudgetRow('r_1', budget.config), costItemId: 'item_1',
      description: 'Meeting space', subsection: 'Workshop', totalCost: '20.00', programFunding: '15.00' }] }),
  }
  expect(validateSurveyAnswers(definition, { ...answers, q_7: 'spoofed' })).toEqual({ answers, errors: {} })
  expect(validateSurveyAnswers(definition, { q_2: 'invalid', q_3: 'NaN' }).errors).toEqual({ q_2: 'email', q_3: 'number' })
})

test('computed templates require exactly their declared earlier sources', () => {
  const definition = createFormDefinition()
  const field = { id: 'result', label: definition.title, type: 'computed', required: false, sourceIds: ['q_1'] }
  const check = (settings: object) => validateDefinition({ ...definition, questions: [...definition.questions, { ...field, ...settings }],
    pages: [{ ...definition.pages[0], questionIds: ['q_1', 'result'] }] }).kind
  const template = { en: 'Name {{q_1}} ({{q_1}})', fr: 'Nom {{q_1}} ({{q_1}})' }
  expect(check({ template })).toBe('valid')
  for (const fr of ['Nom', '{{missing}}', '{{q_1}}', '{{q_1}}{{q_1}} {{bad id}}', 'x'.repeat(500) + '{{q_1}}{{q_1}}'])
    expect(check({ template: { ...template, fr } })).toBe('invalid')
  for (const settings of [{ template: template.en }, { template, sourceIds: ['q_1', 'q_1'] },
    { template: { en: '{{result}}', fr: '{{result}}' }, sourceIds: ['result'] }])
    expect(check(settings)).toBe('invalid')
})

test('rejects incomplete grant settings and invalid tables before saving', () => {
  for (const type of ['activities', 'budget', 'table'] as const) {
    const { definition } = addFormField({ definition: createFormDefinition(), type, nextQuestionSequence: 2 })
    const question = definition.questions[1]
    if (question?.type === 'activities') question.config.requireOutcomes = true
    if (question?.type === 'budget') question.config.fiscalYears = []
    if (question?.type === 'table') question.maxRows = 101
    expect(applicationQuestionSchema.safeParse(question).success).toBe(false)
    expect(validateDefinition(definition).kind).toBe('invalid')
  }
})

test('calculated text displays localized choices and omits unknown, malformed and hidden answers', () => {
  const definition = createFormDefinition()
  const { definition: built } = addFormField({ definition, nextQuestionSequence: 2, type: 'computed' })
  const result = built.questions[1]
  if (result?.type !== 'computed') throw new Error('Missing calculation')
  const options = [{ value: 'c_n', label: { en: 'North', fr: 'Nord' } }, { value: 'c_s', label: { en: 'South', fr: 'Sud' } }]
  for (const type of ['select', 'checkboxes', 'multiselect'] as const) {
    const source = { type, options, id: 'q_1', label: definition.title, required: false }
    const render = (raw: string, locale: 'en' | 'fr', active = true) =>
      computedValue(result, ['r_1'], { 'q_1@r_1': raw }, new Set(active ? ['q_1@r_1'] : []), new Map([[source.id, source]]), locale)
    const single = type === 'select'
    const answer = single ? 'c_n' : '["c_n","c_s"]'
    expect(render(answer, 'en')).toBe(single ? 'North' : 'North, South')
    expect(render(answer, 'fr')).toBe(single ? 'Nord' : 'Nord, Sud')
    expect(render(answer, 'fr', false)).toBe('')
    expect(render(single ? 'c_missing' : '["c_missing"]', 'en')).toBe('')
    expect(render('{"invalid":true}', 'fr')).toBe('')
  }
})
