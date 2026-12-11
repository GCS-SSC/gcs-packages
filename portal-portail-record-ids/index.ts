import Sqids from 'sqids'

export const recordIdAlphabet = 'ACDEFHJKMNPQRTUVWXY34679'
const sqids = new Sqids({ alphabet: recordIdAlphabet, minLength: 4 })
const prefixes = {
  agency: 'G', agreement: 'A', audit: 'Z', category: 'B', claim: 'C', context: 'X', draft: 'D', expense: 'E',
  fiscalYear: 'Y', forecast: 'F', form: 'M', intake: 'I', key: 'K', opportunity: 'P',
  organization: 'N', person: 'H', program: 'V', proponent: 'T', publication: 'U', record: 'R',
  section: 'Q', source: 'J', stream: 'W', submission: 'S'
} as const
export type RecordKind = keyof typeof prefixes
const maximumBytes = 512

export function displayRecordId(kind: RecordKind, id: string | number | null | undefined): string {
  if (id === null || id === undefined || id === '') return ''
  const value = String(id)
  const ordinal = Number(value)
  if (/^(0|[1-9][0-9]*)$/.test(value) && Number.isSafeInteger(ordinal)) {
    return prefixes[kind] + '-' + sqids.encode([ordinal])
  }
  const bytes = new TextEncoder().encode(value)
  const numbers: number[] = [0]
  for (let offset = 0; offset < bytes.length; offset += 6) {
    let chunk = 1
    for (const byte of bytes.subarray(offset, offset + 6)) chunk = chunk * 256 + byte
    numbers.push(chunk)
  }
  return prefixes[kind] + '-' + sqids.encode(numbers)
}

export function readRouteId(kind: RecordKind, value: string): string
export function readRouteId<T>(kind: RecordKind, value: T): T
export function readRouteId(kind: RecordKind, value: unknown): unknown {
  if (typeof value !== 'string') return value
  if (!value.startsWith(prefixes[kind] + '-')) return ''
  const encoded = value.slice(2)
  if (encoded.length > maximumBytes * 3 || !encoded || [...encoded].some(letter => !recordIdAlphabet.includes(letter))) return ''
  const bytes: number[] = []
  const numbers = sqids.decode(encoded)
  if (numbers.length === 1) {
    const id = String(numbers[0])
    return displayRecordId(kind, id) === value ? id : ''
  }
  const [textMarker, ...chunks] = numbers
  if (textMarker !== 0) return ''
  for (const number of chunks) {
    let chunk = number
    const decoded: number[] = []
    while (chunk > 1 && decoded.length < 6) {
      decoded.unshift(chunk % 256)
      chunk = Math.floor(chunk / 256)
    }
    if (chunk !== 1 || !decoded.length) return ''
    bytes.push(...decoded)
  }
  if (!bytes.length || bytes.length > maximumBytes) return ''
  try {
    const id = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Uint8Array.from(bytes))
    return displayRecordId(kind, id) === value ? id : ''
  } catch {
    return ''
  }
}

export function routeRecordId(kind: RecordKind, id: string): string {
  return readRouteId(kind, id) ? id : displayRecordId(kind, id)
}

const recordQueryKeys = new Set(['agency', 'agreement', 'claim', 'context', 'draft', 'forecast', 'opportunity',
  'organization', 'person', 'record', 'source', 'stream', 'submission'])

export function recordQueryKind(key: string, path = ''): RecordKind | undefined {
  if (path === '/funding' && key === 'group') return 'program'
  if (path === '/forms' && key === 'section') return 'section'
  if (key === 'submission' && /^\/agreements\/[^/]+\/claims$/.test(path)) return 'claim'
  if (key === 'submission' && /^\/agreements\/[^/]+\/forecasts$/.test(path)) return 'forecast'
  if (recordQueryKeys.has(key) && isRecordKind(key)) return key
}

function isRecordKind(key: string): key is RecordKind {
  return Object.hasOwn(prefixes, key)
}

const collections: Record<string, RecordKind> = {
  agreements: 'agreement', forms: 'form', funding: 'opportunity', organizations: 'organization'
}

export function encodeRecordQuery<T>(query: Record<string, T>, path = ''): Record<string, T | string> {
  return Object.fromEntries(Object.entries(query).map(([key, value]) => {
    const kind = recordQueryKind(key, path)
    return [key, typeof value === 'string' && kind ? routeRecordId(kind, value) : value]
  }))
}

export function encodeRecordPath(path: string): string {
  return path.replace(/^\/(agreements|forms|funding|organizations)\/([^/]+)(?:\/(forms|form-categories)\/([^/]+))?(?=\/|$)/,
    (match: string, collection: string, record: string, forms?: string, form?: string) => {
      if (collection === 'funding' && record === 'applications') return match
      try {
        const first = routeRecordId(collections[collection] ?? 'record', decodeURIComponent(record))
        return `/${collection}/${first}${forms && form ? '/' + forms + '/' + routeRecordId(forms === 'forms' ? 'form' : 'category', decodeURIComponent(form)) : ''}`
      } catch {
        return match
      }
    })
}
