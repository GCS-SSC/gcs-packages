import { expect, test } from 'bun:test'
import { createFormDefinition, removeFormField } from '@gcs-ssc-portal-portail/forms'
import type { FieldRule, SurveyCondition } from '@gcs-ssc-portal-portail/forms'

const when: SurveyCondition = { match: 'all', conditions: [{ match: 'any', conditions: [{ questionId: 'city', operator: 'answered' }] }] }
const target = { kind: 'question', questionId: 'city' } as const

function draft() {
  const definition = createFormDefinition()
  definition.title.en = ''
  const city = definition.questions[0]!
  if (city.type !== 'text') throw new Error()
  city.id = 'city'
  city.label = { en: 'City', fr: 'Ville' }
  const district = { ...city, id: 'district', label: { en: 'District', fr: 'District' } }
  definition.questions.push(district)
  const page = definition.pages[0]!
  page.questionIds = [city.id, district.id]
  return { definition, district, page }
}

const rules: FieldRule[] = [
  { kind: 'compare', operator: 'notEquals', target },
  { kind: 'required', when },
  { kind: 'group', mode: 'all', questionIds: ['city', 'district'] },
]

for (const rule of rules) {
  test(`a blank title cannot bypass a ${rule.kind} reference during removal`, () => {
    const { definition, district } = draft()
    district.rules = [rule]
    const before = structuredClone(definition)
    const remove = () => removeFormField({ definition, questionId: 'city' })
    expect(remove()).toEqual({ kind: 'referenced', questionIds: ['district'] })
    expect(definition).toEqual(before)
    delete district.rules
    const result = remove()
    if (result.kind !== 'removed') throw new Error()
    expect(result.definition.questions).toEqual([district])
    expect(result.definition.pages[0]?.questionIds).toEqual(['district'])
  })
}

test('a blank title preserves branch, group visibility and submission title references', () => {
  const { definition, page } = draft()
  const remove = () => removeFormField({ definition, questionId: 'city' })
  page.branches.push({ when, destination: { kind: 'end' } })
  expect(remove().kind).toBe('referenced')
  page.branches = []
  page.questionIds = ['city']
  page.groups.push({ id: 'group', title: page.title, visibleWhen: when, groups: [], questionIds: ['district'] })
  expect(remove().kind).toBe('referenced')
  delete page.groups[0]!.visibleWhen
  definition.submissionTitleQuestionId = 'city'
  expect(remove().kind).toBe('referenced')
})

test('an unfinished repeat preserves children used for uniqueness', () => {
  const { definition, district, page } = draft()
  const repeat = { id: 'locations', label: page.title, required: false, type: 'repeat', maxItems: 10 } as const
  definition.questions.unshift({ ...repeat, rules: [{ kind: 'unique', questionIds: ['city'] }] })
  page.questionIds = [repeat.id]
  page.groups.push({ id: 'group', title: page.title, repeatFor: repeat.id, groups: [], questionIds: ['city', district.id] })
  expect(removeFormField({ definition, questionId: 'city' })).toEqual({ kind: 'referenced', questionIds: [repeat.id] })
})

test('a blank title preserves table totals, computed sources and dependent choices', () => {
  const { definition, page } = draft()
  const base = { label: page.title, required: false }
  const amount = { ...base, id: 'amount', type: 'number' } as const
  const options = [{ value: 'one', label: page.title }]
  definition.questions = [
    amount,
    { ...base, id: 'table', type: 'table', maxRows: 10, columns: [amount],
      rules: [{ kind: 'total', columnIds: ['amount'], operator: 'equals', target: { kind: 'question', questionId: amount.id } }] },
    { ...base, id: 'computed', type: 'computed', template: { en: 'Total {{amount}}', fr: 'Montant {{amount}}' }, sourceIds: [amount.id] },
    { ...base, id: 'city', type: 'select', options },
    { ...base, id: 'district', type: 'select', options, dependsOn: { questionId: 'city', optionsByValue: { one: options } } },
  ]
  page.questionIds = definition.questions.map(question => question.id)
  expect(removeFormField({ definition, questionId: amount.id })).toEqual({ kind: 'referenced', questionIds: ['table', 'computed'] })
  expect(removeFormField({ definition, questionId: 'city' })).toEqual({ kind: 'referenced', questionIds: ['district'] })
})
