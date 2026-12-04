import { z } from 'zod'

export const ApiErrorTranslationSchema = z.object({
  key: z.string().min(1),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
})
export const ApiErrorDetailSchema = z.object({
  path: z.string(),
  message: z.string().min(1),
  code: z.string().optional(),
  translation: ApiErrorTranslationSchema.optional(),
})
export const ApiErrorDataSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  translation: ApiErrorTranslationSchema.optional(),
  details: z.array(ApiErrorDetailSchema).optional(),
  warnings: z.array(z.unknown()).optional(),
})
export type ApiErrorTranslation = z.infer<typeof ApiErrorTranslationSchema>
export type ApiErrorDetail = z.infer<typeof ApiErrorDetailSchema>
export type ApiErrorData = z.infer<typeof ApiErrorDataSchema>

const httpStatus = z.number().int().min(400).max(599)
const transport = z.object({
  statusCode: httpStatus.optional().catch(undefined),
  status: httpStatus.optional().catch(undefined),
  response: z.object({ status: httpStatus }).optional().catch(undefined),
  data: z.unknown().optional(),
})
const responseEnvelope = z.object({ statusCode: httpStatus.optional().catch(undefined), data: z.unknown().optional() })

export function readApiError(error: unknown) {
  const outer = transport.safeParse(error)
  if (!outer.success) return {}
  const { statusCode, status, response, data } = outer.data
  const nested = responseEnvelope.safeParse(data)
  const payload = ApiErrorDataSchema.safeParse(nested.data?.data ?? data)
  return {
    status: statusCode ?? status ?? response?.status ?? nested.data?.statusCode,
    data: payload.data,
  }
}

export type ApiErrorTranslator = (translation: ApiErrorTranslation) => string | undefined

export function presentApiError(error: unknown, fallback: string, translate?: ApiErrorTranslator) {
  const { status, data } = readApiError(error)
  const message = (entry: Pick<ApiErrorData, 'translation' | 'message'>) =>
    (entry.translation && translate?.(entry.translation)) || entry.message
  return {
    status,
    code: data?.code,
    message: data ? message(data) : fallback,
    details: data?.details?.map(detail => ({ ...detail, message: message(detail) })) ?? [],
  }
}
