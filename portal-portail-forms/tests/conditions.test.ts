import { expect, test } from 'bun:test'
import {
  addFormField, createFormDefinition, resolveSurvey, validateDefinition, validateSurveyAnswers,
  type SurveyCondition, type SurveyPredicate,
} from '@gcs-ssc-portal-portail/forms'

function conditionalForm(type: 'number' | 'table' | 'currency' | 'text', predicate: SurveyPredicate) {
  const source = addFormField({ definition: createFormDefinition(), nextQuestionSequence: 2, type })
  const { definition } = addFormField({ definition: source.definition, nextQuestionSequence: 3, type: 'email' })
  const when: SurveyCondition = { match: 'all', conditions: [predicate] }
  const email = definition.questions[2]!
  if (email.type !== 'email') throw new Error('Expected email')
  email.rules = [{ kind: 'required', when }]
  definition.pages[0]!.branches = [{ when, destination: { kind: 'end', message: definition.title } }]
  const visible = addFormField({ definition, nextQuestionSequence: 4, type: 'text' }).definition
  visible.questions[3]!.visibleWhen = when
  return visible
}

test('equivalent decimal answers require email, reveal the dependent field and take the branch', () => {
  for (const type of ['number', 'currency'] as const) {
    const form = conditionalForm(type, { questionId: 'q_2', operator: 'equals', value: '1' })
    expect(validateDefinition(form).kind).toBe('valid')
    const answers = { q_2: '1.00' }
    expect(validateSurveyAnswers(form, answers).errors).toEqual({ q_3: 'required' })
    expect(resolveSurvey(form, answers).questionIds).toContain('q_4')
    expect(resolveSurvey(form, answers).ending).toEqual(form.title)
    expect(validateSurveyAnswers(form, { ...answers, q_3: 'user@example.org' }).errors).toEqual({})
  }
})

test('number conditions reject invalid literals and table conditions only test presence', () => {
  for (const operator of ['equals', 'notEquals', 'lessThan', 'greaterThan'] as const) {
    for (const value of ['xyz', '1e2', ' ', '9'.repeat(310)]) {
      expect(validateDefinition(conditionalForm('number', { questionId: 'q_2', operator, value })).kind).toBe('invalid')
    }
    expect(validateDefinition(conditionalForm('table', { questionId: 'q_2', operator, value: '1' })).kind).toBe('invalid')
  }
})

test('decimal inequality preserves precision and never matches an invalid or blank number', () => {
  const form = conditionalForm('number', { questionId: 'q_2', operator: 'notEquals', value: '-0.00' })
  for (const q_2 of ['0', '.0', '', 'xyz']) expect(resolveSurvey(form, { q_2 }).ending).toBeUndefined()
  expect(resolveSurvey(form, { q_2: '-.01' }).ending).toEqual(form.title)
  const exact = conditionalForm('number', { questionId: 'q_2', operator: 'equals', value: '9007199254740992' })
  expect(resolveSurvey(exact, { q_2: '9007199254740993' }).ending).toBeUndefined()
  const text = conditionalForm('text', { questionId: 'q_2', operator: 'equals', value: '1' })
  expect(resolveSurvey(text, { q_2: '1.00' }).ending).toBeUndefined()
})

test('removing the last table row reverses visibility, conditional email and branching', () => {
  const row = JSON.stringify([{ id: 'r_1', cells: { column_1: 'Workshop' } }])
  for (const operator of ['answered', 'notAnswered'] as const) {
    const form = conditionalForm('table', { questionId: 'q_2', operator })
    expect(validateDefinition(form).kind).toBe('valid')
    for (const q_2 of [row, '[]', '']) {
      const matches = (operator === 'answered') === (q_2 === row)
      const route = resolveSurvey(form, { q_2, q_4: 'previous' })
      expect(route.questionIds.includes('q_4')).toBe(matches)
      expect(route.answers.q_4).toBe(matches ? 'previous' : undefined)
      expect(route.ending).toEqual(matches ? form.title : undefined)
      expect(validateSurveyAnswers(form, { q_2 }).errors).toEqual(matches ? { q_3: 'required' } : {})
    }
  }
})
