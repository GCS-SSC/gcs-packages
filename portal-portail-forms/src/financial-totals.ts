import { centsText, financialAnswerCents, readClaimAnswer, readForecastAnswer } from './vendor/index'
import type { FinancialQuestion } from './vendor/index'
import type { MoneyDraft } from './money'

export type { MoneyDraft } from './money'

export function parseMoneyDraft(value: string): MoneyDraft {
  if (!value.trim()) return { kind: 'blank' }
  try { return { kind: 'valid', cents: financialAnswerCents(value) } } catch { return { kind: 'invalid' } }
}

export function financialTotal(question: FinancialQuestion, raw: string): string | null {
  const answer = question.type === 'claim' ? readClaimAnswer(raw) : readForecastAnswer(raw)
  if (!answer || !answer.rows.length) return null
  if (question.type === 'forecast' && answer.rows.some(row => 'amounts' in row && row.amounts.length !== (question.config.cadence === 'quarterly' ? 4 : 12))) return null
  const values = answer.rows.flatMap(row => 'amount' in row ? [row.amount] : row.amounts)
  let total = 0n
  for (const value of values) {
    const amount = parseMoneyDraft(value)
    if (amount.kind !== 'valid') return null
    total += amount.cents
  }
  return centsText(total)
}
