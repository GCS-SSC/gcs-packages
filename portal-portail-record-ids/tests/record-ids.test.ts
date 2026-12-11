import { expect, test } from 'bun:test'
import Sqids from 'sqids'
import { recordIdAlphabet, displayRecordId, encodeRecordPath, encodeRecordQuery, readRouteId, routeRecordId } from '../index'

test('starts numeric Sqids at four characters and grows without collisions', () => {
  const claim = displayRecordId('claim', 1)
  const forecast = displayRecordId('forecast', 1)
  expect(claim).toMatch(/^C-[ACDEFHJKMNPQRTUVWXY34679]{4}$/)
  expect(forecast).toBe('F-' + claim.slice(2))
  expect(readRouteId('claim', forecast)).toBe('')
  expect(readRouteId('forecast', forecast)).toBe('1')
  expect(displayRecordId('claim', Number.MAX_SAFE_INTEGER).length).toBeGreaterThan(claim.length)
  expect(readRouteId('claim', displayRecordId('claim', Number.MAX_SAFE_INTEGER))).toBe(String(Number.MAX_SAFE_INTEGER))
})

test('allocates short browser references for sequential database IDs and retires padded links', () => {
  const ids = Array.from({ length: 1000 }, (_, index) => String(index + 2000))
  const references = ids.map(id => displayRecordId('submission', id))
  expect(new Set(references).size).toBe(ids.length)
  expect(references.every(reference => reference.length === 6)).toBe(true)
  expect(references.map(reference => readRouteId('submission', reference))).toEqual(ids)
  const old = new Sqids({ alphabet: recordIdAlphabet, minLength: 5 })
  expect(readRouteId('claim', 'C-' + old.encode([2000]))).toBe('')
})

test('encodes existing textual and numeric keys reversibly under their entity prefix', () => {
  const identifiers = ['0', '001', 'demo-agreement', 'a1fde999-6fe9-49bf-b7a2-dfd9c533356e',
    '9007199254740993', 'A\u0000B', 'Québec-123', 'x'.repeat(128)]
  const displays = identifiers.map(id => displayRecordId('agreement', id))
  expect(new Set(displays).size).toBe(identifiers.length)
  expect(displays.every(value => /^A-[ACDEFHJKMNPQRTUVWXY34679]{4,}$/.test(value))).toBe(true)
  identifiers.forEach((id, index) => {
    expect(routeRecordId('agreement', id)).toBe(displays[index])
    expect(readRouteId('agreement', routeRecordId('agreement', id))).toBe(id)
  })
  expect(displayRecordId('claim', 42)).toBe(displayRecordId('claim', '42'))
})

test('encodes scoped browser paths and matches displayed ID values', () => {
  const encoded = `/agreements/${routeRecordId('agreement', 'agreement-1')}/forms/${routeRecordId('form', 'form-2')}`
  expect(encodeRecordPath('/agreements/agreement-1/forms/form-2')).toBe(encoded)
  expect(encodeRecordPath(encoded)).toBe(encoded)
  const categoryPath = encodeRecordPath('/agreements/1304/form-categories/2000')
  expect(categoryPath).toBe('/agreements/' + routeRecordId('agreement', '1304') + '/form-categories/' + routeRecordId('category', '2000'))
  expect(encodeRecordPath(categoryPath)).toBe(categoryPath)
  expect(readRouteId('category', '2000')).toBe('')
  expect(encodeRecordQuery({ group: '2010', stream: '2020' }, '/funding')).toEqual({
    group: routeRecordId('program', '2010'), stream: routeRecordId('stream', '2020')
  })
  expect(encodeRecordQuery({ submission: '2000' }, '/agreements/100/claims')).toEqual({ submission: routeRecordId('claim', '2000') })
  expect(encodeRecordQuery({ submission: '2000' }, '/agreements/100/forecasts')).toEqual({ submission: routeRecordId('forecast', '2000') })
  expect(encodeRecordQuery({ section: 'section-id' }, '/forms')).toEqual({ section: routeRecordId('section', 'section-id') })
  expect(encodeRecordQuery({ section: 'communications' }, '/agreements')).toEqual({ section: 'communications' })
  expect(encodeRecordPath('/funding/applications')).toBe('/funding/applications')
  expect(encodeRecordPath('/agreements/%')).toBe('/agreements/%')
  expect(encodeRecordPath('/funding/' + encodeURIComponent('Québec'))).toBe('/funding/' + routeRecordId('opportunity', 'Québec'))
  expect(encodeRecordQuery({ organization: 'org', draft: 'draft', lang: 'fr', revision: '1', mode: null }))
    .toEqual({ organization: routeRecordId('organization', 'org'), draft: routeRecordId('draft', 'draft'), lang: 'fr', revision: '1', mode: null })
})

test('rejects retired, mismatched and malformed browser identifiers', () => {
  for (const invalid of ['demo-agreement', '~XFDUTQ7W', 'A-', 'A-0O1IL', 'A-AC', 'A-' + 'A'.repeat(1537)]) {
    expect(readRouteId('agreement', invalid)).toBe('')
  }
  expect(readRouteId('agreement', undefined)).toBeUndefined()
  expect(routeRecordId('agreement', '')).toBe('')
})
