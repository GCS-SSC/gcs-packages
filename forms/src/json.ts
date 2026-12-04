import { validateDefinition } from './builder'
import type { FinancialConfig } from './vendor/index'

export const maximumDefinitionFileBytes = 1_048_576

export function importDefinitionJson(text: string, financialSource?: FinancialConfig) {
  if (new TextEncoder().encode(text).byteLength > maximumDefinitionFileBytes) return { kind: 'file-error' } as const
  let input: unknown
  try { input = JSON.parse(text) } catch { return { kind: 'file-error' } as const }
  return validateDefinition(input, financialSource)
}

export function exportDefinitionJson(definition: unknown, financialSource?: FinancialConfig) {
  const validation = validateDefinition(definition, financialSource)
  return validation.kind === 'invalid' ? validation : { kind: 'exported', json: JSON.stringify(validation.definition, null, 2) } as const
}
