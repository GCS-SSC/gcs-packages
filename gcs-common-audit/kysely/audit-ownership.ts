export type AuditOwnershipRow = Readonly<Record<string, unknown>>
export type AuditOwnership =
  | { type: 'agency'; agencyIds: string[] }
  | { type: 'global'; reason: string }
  | { type: 'unresolved'; reason: string }
