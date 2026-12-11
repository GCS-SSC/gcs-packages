import { expect, test } from 'bun:test'
import { addFormField, createFormDefinition, exportDefinitionJson, importDefinitionJson, maximumDefinitionFileBytes } from '@gcs-ssc-portal-portail/forms'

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
