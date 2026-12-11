import { expect, test } from 'bun:test'
import { presentApiError, readApiError } from '../index'
import { createApiError, throwApiError, validationDetails } from '../server/h3'

test('decodes direct H3 and nested fetch errors as the same GCS-compatible payload', () => {
  const error = createApiError(403, 'Access denied')
  const data = { code: 'AUTH_FORBIDDEN', message: 'Access denied', translation: { key: 'apiErrors.auth.forbidden' } }
  expect(readApiError(error)).toEqual({ status: 403, data })
  expect(readApiError({ response: { status: 403 }, data: { statusCode: 403, data } })).toEqual({ status: 403, data })
  expect(readApiError({ data: { statusCode: 403, data } })).toEqual({ status: 403, data })
})

test('handles status-only, invalid and unexpected errors without rendering arbitrary exception text', () => {
  expect(readApiError({ statusCode: '401', status: 409, response: { status: 422 } }).status).toBe(409)
  expect(readApiError({ status: 200, response: { status: 503 }, data: { message: 'Invalid payload' } })).toEqual({ status: 503, data: undefined })
  expect(presentApiError(new Error('internal detail'), 'Try again')).toEqual({
    status: undefined, code: undefined, message: 'Try again', details: [],
  })
  expect(readApiError(null)).toEqual({})
  expect(readApiError({ response: { status: '500' } }).status).toBeUndefined()
  expect(createApiError(418, 'Unavailable').data?.code).toBe('REQUEST_FAILED')
})

test('localizes known translations and preserves validation paths and messages', () => {
  const details = validationDetails([
    { path: ['forms', 0, 'title'], code: 'required' },
    { path: ['forms', 1], code: 'invalid', message: 'Invalid form' },
  ])
  expect(details[0]).toEqual({ path: 'forms.0.title', code: 'required', message: 'Check this field.' })
  const error = createApiError(400, 'Invalid request', {
    code: 'VALIDATION_FAILED',
    translation: { key: 'apiErrors.validation.failed', params: { count: 2 } },
    details: [{ ...details[0]!, translation: { key: 'field.required' } }, details[1]!],
  })
  expect(presentApiError(error, 'Try again', ({ key }) => key === 'field.required' ? 'Champ obligatoire' : 'Requête invalide'))
    .toMatchObject({ status: 400, code: 'VALIDATION_FAILED', message: 'Requête invalide',
      details: [{ message: 'Champ obligatoire' }, { message: 'Invalid form' }] })
  expect(presentApiError(error, 'Try again', () => undefined).message).toBe('Invalid request')
  expect(() => throwApiError(409, 'Revision changed')).toThrow('Revision changed')
})
