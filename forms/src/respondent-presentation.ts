import { centsText } from './vendor/grants'
import { readClaimAnswer, readForecastAnswer, financialAnswerCents, financialMessage } from './vendor/financial'
import type { FinancialQuestion, FinancialIssue, FinancialConfig } from './vendor/financial'
import { formatMoney } from './money'
import type { SurveyError } from './vendor/answers'
import type { SurveyQuestion } from './vendor/model'

export function presentFinancialMessage(input: { issue: FinancialIssue; locale: 'en' | 'fr'; currency: FinancialConfig['currency'] }): string {
  const displayLimit = 'limit' in input.issue ? formatMoney(input.issue.limit, input.locale, input.currency) : undefined
  return financialMessage(input.issue, input.locale, displayLimit)
}

const ordinaryMessages = {
  required: { en: 'Complete this answer.', fr: 'Répondez à cette question.' },
  email: { en: 'Enter an email address such as name@example.com.', fr: 'Saisissez une adresse courriel comme nom@example.com.' },
  number: { en: 'Enter a number using a period for decimals.', fr: 'Saisissez un nombre avec un point pour les décimales.' },
  date: { en: 'Enter a valid date (YYYY-MM-DD).', fr: 'Saisissez une date valide (AAAA-MM-JJ).' },
  choice: { en: 'Check the selections or entries in this answer.', fr: 'Vérifiez les choix ou les entrées de cette réponse.' },
  length: { en: 'Shorten this answer.', fr: 'Raccourcissez cette réponse.' },
  unknown: { en: 'A saved answer is not recognized in this form.', fr: 'Une réponse enregistrée n’est pas reconnue dans ce formulaire.' },
  rule: { en: 'Review this answer.', fr: 'Vérifiez cette réponse.' },
} satisfies Record<SurveyError, { en: string; fr: string }>

export function presentOrdinaryMessage(input: {
  code: SurveyError; locale: 'en' | 'fr'; question?: SurveyQuestion
}): string {
  const { code, locale, question } = input
  if (code === 'length' && (question?.type === 'text' || question?.type === 'textarea'))
    return locale === 'fr' ? `Utilisez au plus ${question.maxLength} caractères.` : `Use no more than ${question.maxLength} characters.`
  if (code === 'choice' && question?.type === 'select')
    return locale === 'fr' ? 'Choisissez une option proposée.' : 'Choose an available option.'
  return ordinaryMessages[code][locale]
}

export { attachmentMetadataSchema } from './vendor/designer-fields'
export type { AttachmentMetadata } from './vendor/designer-fields'

export type MoneyDraft = { kind: 'blank' } | { kind: 'invalid' } | { kind: 'valid'; cents: bigint }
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
