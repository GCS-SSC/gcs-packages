import { expect, test } from 'bun:test'
import { addFormField, createFormDefinition, exportDefinitionJson, importDefinitionJson, maximumDefinitionFileBytes, validateDefinition } from '@gcs-ssc-portal-portail/forms'

test('round-trips a bilingual definition created with the builder API', () => {
  const { definition } = addFormField({ definition: createFormDefinition(), nextQuestionSequence: 2, type: 'repeat' })
  const result = exportDefinitionJson(definition)
  if (result.kind !== 'exported') throw new Error('Expected a valid definition')
  expect(importDefinitionJson(result.json)).toEqual({ kind: 'valid', definition })
})

test('distinguishes invalid definitions, malformed JSON, and the byte limit', () => {
  expect(importDefinitionJson('{}').kind).toBe('invalid')
  expect(importDefinitionJson('{').kind).toBe('file-error')
  expect(importDefinitionJson('é'.repeat(maximumDefinitionFileBytes / 2 + 1)).kind).toBe('file-error')
  expect(exportDefinitionJson({}).kind).toBe('invalid')
})

for (const placed of [false, true]) {
  const definition = createFormDefinition()
  const page = definition.pages[0]!
  if (placed) page.questionIds.push('missing')
  page.branches.push({
    when: { match: 'all', conditions: [{ questionId: 'missing', operator: 'answered' }] },
    destination: { kind: 'end' },
  })
  test(`validation rejects a missing branch source with placement = ${placed}`, () => {
    expect(validateDefinition(definition).kind).toBe('invalid')
  })
  test(`JSON import rejects a missing branch source with placement = ${placed}`, () => {
    expect(importDefinitionJson(JSON.stringify(definition)).kind).toBe('invalid')
  })
}

test('an optional submission title must reference an existing question when supplied', () => {
  const definition = createFormDefinition()
  definition.submissionTitleQuestionId = 'missing'
  expect(importDefinitionJson(JSON.stringify(definition)).kind).toBe('invalid')
  definition.submissionTitleQuestionId = 'q_1'
  expect(importDefinitionJson(JSON.stringify(definition)).kind).toBe('valid')
})
