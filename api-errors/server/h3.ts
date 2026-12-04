import { createError } from 'h3'
import type { ApiErrorData, ApiErrorDetail } from '../index.ts'

const defaults: Readonly<Record<number, { code: string; key?: string }>> = {
  400: { code: 'INVALID_REQUEST' },
  401: { code: 'AUTH_UNAUTHORIZED', key: 'apiErrors.auth.unauthorized' },
  403: { code: 'AUTH_FORBIDDEN', key: 'apiErrors.auth.forbidden' },
  404: { code: 'NOT_FOUND' },
  409: { code: 'CONFLICT' },
  413: { code: 'PAYLOAD_TOO_LARGE' },
  422: { code: 'VALIDATION_FAILED', key: 'apiErrors.validation.failed' },
  429: { code: 'TOO_MANY_REQUESTS' },
  503: { code: 'SERVICE_UNAVAILABLE' },
}

export function createApiError(statusCode: number, message: string, options: Partial<Omit<ApiErrorData, 'message'>> = {}) {
  const fallback = defaults[statusCode]
  const translation = options.translation ?? (fallback?.key ? { key: fallback.key } : undefined)
  return createError({
    statusCode, statusMessage: message, message,
    data: { ...options, code: options.code ?? fallback?.code ?? 'REQUEST_FAILED', message, translation } satisfies ApiErrorData,
  })
}

export function throwApiError(statusCode: number, message: string, options?: Partial<Omit<ApiErrorData, 'message'>>): never {
  throw createApiError(statusCode, message, options)
}

export function validationDetails(issues: readonly { path: readonly PropertyKey[]; code: string; message?: string }[]): ApiErrorDetail[] {
  return issues.map(issue => ({
    path: issue.path.map(String).join('.'),
    code: issue.code,
    message: issue.message ?? 'Check this field.',
  }))
}
