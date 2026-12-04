import { z } from 'zod'

// Snapshot of the sibling GCS common address model country catalogue.
export const addressCountryCodes = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ')

export const designerCurrencies = ['CAD', 'USD', 'EUR', 'GBP'] as const
export const uploadDefaults = { maxFiles: 1, maxBytes: 10 * 1024 * 1024 }
export const uploadAcceptSchema = z.string().regex(/^(?:\.[a-z0-9]+|[a-z0-9.+-]+\/(?:[a-z0-9.+-]+|\*))$/i).max(100)
export const uploadSettings = {
  maxFiles: z.number().int().min(1).max(10).optional(),
  maxBytes: z.number().int().min(1).max(25 * 1024 * 1024).optional(),
  accept: z.array(uploadAcceptSchema).max(15).optional(),
}
export const attachmentMetadataSchema = z.object({
  id: z.string().min(1).max(100), name: z.string().min(1).max(255),
  size: z.number().int().min(0), type: z.string().max(255),
}).strict()
export type AttachmentMetadata = z.infer<typeof attachmentMetadataSchema>
const uploadAnswerSchema = z.array(attachmentMetadataSchema).max(10)
  .refine(files => new Set(files.map(file => file.id)).size === files.length)
type UploadSettings = z.infer<z.ZodObject<typeof uploadSettings>>

function json(raw: string): unknown {
  try { return JSON.parse(raw) } catch { return undefined }
}

export function readUploadAnswer(raw: string): AttachmentMetadata[] | null {
  if (!raw) return []
  const parsed = uploadAnswerSchema.safeParse(json(raw))
  return parsed.success ? parsed.data : null
}

export function uploadFileAllowed(file: AttachmentMetadata, settings: UploadSettings): boolean {
  if (file.size > (settings.maxBytes ?? uploadDefaults.maxBytes)) return false
  return !settings.accept?.length || settings.accept.some(entry => {
    const accepted = entry.toLowerCase()
    const type = file.type.toLowerCase()
    if (accepted.startsWith('.')) return file.name.toLowerCase().endsWith(accepted)
    if (accepted.endsWith('/*')) return type.startsWith(accepted.slice(0, -1))
    return type === accepted
  })
}

const part = (key: string, en: string, fr: string, required = false) => ({ key, en, fr, required })
export const addressParts = [
  part('street1', 'Street address', 'Adresse municipale', true),
  part('street2', 'Address line 2', 'Deuxième ligne d’adresse'),
  part('street3', 'Address line 3', 'Troisième ligne d’adresse'),
  part('city', 'City', 'Ville', true),
  part('country', 'Country', 'Pays', true),
  part('subdivision', 'Province, territory or state', 'Province, territoire ou État', true),
  part('postalCode', 'Postal or ZIP code', 'Code postal ou ZIP', true),
  part('mainPhone', 'Main phone', 'Téléphone principal', true),
  part('extension', 'Phone extension', 'Poste téléphonique'),
  part('federalRidingId', 'Federal riding ID', 'Identifiant de la circonscription fédérale', true),
  part('gcAddressId', 'GC address ID', 'Identifiant d’adresse du GC'),
  part('latitude', 'Latitude', 'Latitude'),
  part('longitude', 'Longitude', 'Longitude'),
]
export const contactParts = [
  part('name', 'Full name', 'Nom complet', true),
  part('title', 'Title', 'Titre de civilité'),
  part('businessPhone', 'Business phone', 'Téléphone au travail'),
  part('extension', 'Phone extension', 'Poste téléphonique'),
  part('language', 'Preferred language', 'Langue de préférence', true),
  part('jobTitleEn', 'Job title in English', 'Titre du poste en anglais', true),
  part('jobTitleFr', 'Job title in French', 'Titre du poste en français', true),
  part('primaryAccount', 'Primary contact', 'Personne-ressource principale', true),
  part('email', 'Email address', 'Adresse courriel', true),
]
export const structuredParts = { address: addressParts, contact: contactParts }
export type StructuredKind = keyof typeof structuredParts
const structuredPartValue = z.string().max(255).refine(value => !value.includes('\u0000'))
const structuredSchema = (parts: typeof addressParts) => z.record(z.string(), structuredPartValue)
  .refine(answer => Object.keys(answer).every(key => parts.some(item => item.key === key)))
const structuredSchemas = { address: structuredSchema(addressParts), contact: structuredSchema(contactParts) }

export function readStructuredAnswer(kind: StructuredKind, raw: string): Record<string, string> | null {
  if (!raw) return {}
  const parsed = structuredSchemas[kind].safeParse(json(raw))
  return parsed.success ? parsed.data : null
}

export const canadianSubdivisions = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']

export function structuredPartError(kind: StructuredKind, key: string, raw: string): 'email' | 'choice' | undefined {
  const value = raw.trim()
  if (!value) return
  if (key === 'email' && !z.email().safeParse(value).success) return 'email'
  if (key === 'language' && value !== 'eng' && value !== 'fra') return 'choice'
  if (key === 'primaryAccount' && value !== 'yes' && value !== 'no') return 'choice'
  if (key === 'country' && !addressCountryCodes.includes(value.toUpperCase())) return 'choice'
  if ((key === 'mainPhone' || key === 'businessPhone') && !/^\+?[0-9 ().-]+$/.test(value)) return 'choice'
  if ((key === 'mainPhone' || key === 'businessPhone') && !/^\d{7,15}$/.test(value.replace(/\D/g, ''))) return 'choice'
  if (key === 'extension' && (!/^\d{1,10}$/.test(value) || kind === 'address' && Number(value) > 32767)) return 'choice'
  if (key === 'federalRidingId' && (!/^\d{1,10}$/.test(value) || Number(value) > 2147483647)) return 'choice'
  if (key === 'gcAddressId' && (!/^\d{1,19}$/.test(value) || BigInt(value) > 9223372036854775807n)) return 'choice'
  if (key === 'latitude' || key === 'longitude') {
    const limit = key === 'latitude' ? 90 : 180
    if (!/^-?\d+(?:\.\d+)?$/.test(value) || Math.abs(Number(value)) > limit) return 'choice'
  }
}

export function structuredAnswerError(kind: StructuredKind, raw: string, requireComplete: boolean): 'required' | 'email' | 'choice' | undefined {
  const answer = readStructuredAnswer(kind, raw)
  if (!answer) return 'choice'
  const parts = structuredParts[kind]
  if (requireComplete && parts.some(({ key, required }) => required && !answer[key]?.trim())) return 'required'
  if (kind === 'address' && answer.country?.trim().toUpperCase() === 'CA' && answer.subdivision
    && !canadianSubdivisions.includes(answer.subdivision.trim().toUpperCase())) return 'choice'
  for (const { key } of parts) {
    const error = structuredPartError(kind, key, answer[key] ?? '')
    if (error) return error
  }
}
