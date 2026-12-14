import { expect, test } from 'bun:test'
import { applicationQuestionSchema, countWords, createFormDefinition, questionSchema, validateAnswers, yesNoOptions } from '@gcs-ssc-portal-portail/forms'

const base = { id: 'q_1', required: true, label: { en: 'Question', fr: 'Question' } }
function errors(settings: object, value: string) {
  const question = questionSchema.parse({ ...base, ...settings })
  return validateAnswers({ ...createFormDefinition(), questions: [question] }, { q_1: value })
}

test('counts whitespace-separated words in either language', () => {
  expect(countWords('  \n\t')).toBe(0)
  expect(countWords("  l’été\u00a0à\nSaint-Jean  ")).toBe(3)
})

for (const [type, cap] of [['text', 300], ['textarea', 5000]] as const) {
  test(`${type} uses word limits independently of character defaults`, () => {
    const settings = { type, wordLimit: cap }
    const answer = 'hello '.repeat(cap)
    expect(errors(settings, answer)).toEqual({})
    expect(errors(settings, answer + 'more')).toEqual({ q_1: 'length' })
    for (const wordLimit of [0, -1, 1.5, cap + 1])
      expect(questionSchema.safeParse({ ...base, type, wordLimit }).success).toBe(false)
    expect(errors({ type, maxLength: 2 }, 'abc')).toEqual({ q_1: 'length' })
    const question = questionSchema.parse({ ...base, type, wordLimit: 2 })
    expect(errors(question, 'a b c')).toEqual({ q_1: 'length' })
  })
}

test('limits each description independently', () => {
  const hint = { en: 'a'.repeat(1000), fr: 'é'.repeat(1000) }
  const question = { ...base, type: 'date', hint }
  expect(questionSchema.safeParse(question).success).toBe(true)
  for (const locale of ['en', 'fr'] as const)
    expect(questionSchema.safeParse({ ...question, hint: { ...hint, [locale]: hint[locale] + 'a' } }).success).toBe(false)
})

test('ordinary required radios accept No and reject missing or multiple values', () => {
  const settings = { type: 'select', presentation: 'radio', options: yesNoOptions() }
  expect(errors(settings, 'no')).toEqual({})
  expect(errors(settings, '')).toEqual({ q_1: 'required' })
  expect(errors(settings, '["yes","no"]')).toEqual({ q_1: 'choice' })
})

test('application choices need distinct values and labels in each language', () => {
  const options = yesNoOptions()
  const settings = { ...base, type: 'checkboxes', options }
  expect(applicationQuestionSchema.safeParse(settings).success).toBe(true)
  for (const invalid of [options.slice(0, 1), options.map(option => ({ ...option, value: 'same' })), options.map(option => ({ ...option, label: { ...option.label, fr: 'Même' } }))])
    expect(applicationQuestionSchema.safeParse({ ...settings, options: invalid }).success).toBe(false)
  expect(errors(settings, '["no","yes"]')).toEqual({})
  expect(errors(settings, '["no","no"]')).toEqual({ q_1: 'choice' })
  expect(errors(settings, '[]')).toEqual({ q_1: 'required' })
})

test('requires a real ISO calendar date', () => {
  expect(errors({ type: 'date' }, '2024-02-29')).toEqual({})
  for (const value of ['2023-02-29', '2024-04-31', '0000-01-01', '29/02/2024'])
    expect(errors({ type: 'date' }, value)).toEqual({ q_1: 'date' })
})

test('applies configured file type, count and size to metadata only', () => {
  const settings = { type: 'upload', accept: ['.pdf'], maxFiles: 1, maxBytes: 100 }
  expect(applicationQuestionSchema.safeParse({ ...base, type: 'upload' }).success).toBe(false)
  expect(applicationQuestionSchema.safeParse({ ...base, ...settings }).success).toBe(true)
  const file = { id: 'a', name: 'example.PDF', type: 'application/pdf', size: 100 }
  expect(errors(settings, JSON.stringify([file]))).toEqual({})
  for (const files of [[{ ...file, name: 'example.pdf.exe' }], [{ ...file, size: 101 }], [file, { ...file, id: 'b' }], [{ ...file, bytes: 'data' }]])
    expect(errors(settings, JSON.stringify(files))).toEqual({ q_1: 'choice' })
})
