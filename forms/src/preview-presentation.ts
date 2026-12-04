import { baseQuestionId, fieldRuleErrors, financialIssues, financialMessage, moneyCents, parseList, resolveSurvey } from './vendor/index'
import type { FinancialConfig, FinancialIssue, SurveyAnswers, SurveyDefinition } from './vendor/index'

type Locale = 'en' | 'fr'

export function repeatEntryOrdinal({ definition, answers, key }: {
  definition: SurveyDefinition; answers: SurveyAnswers; key: string
}): number | undefined {
  const parts = key.split('@')
  const questionId = parts[0]
  const rowId = parts[1]
  if (parts.length !== 2 || !questionId || !rowId) return undefined
  const group = definition.pages.flatMap(page => page.groups).find(item => item.questionIds.includes(questionId))
  if (!group?.repeatFor) return undefined
  const index = parseList(answers[group.repeatFor]).findIndex(row => row.id === rowId)
  return index < 0 ? undefined : index + 1
}

function currencyAmount(value: string, currency: FinancialConfig['currency'], locale: Locale): string {
  const cents = moneyCents(value)
  const absolute = cents < 0n ? -cents : cents
  const whole = absolute / 100n
  const fraction = String(absolute % 100n).padStart(2, '0')
  const signedWhole = cents < 0n ? whole === 0n ? -0 : -whole : whole
  const formatter = new Intl.NumberFormat(locale === 'fr' ? 'fr-CA' : 'en-CA', {
    style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: 2, maximumFractionDigits: 2,
  })
  return formatter.formatToParts(signedWhole).map(part => part.type === 'fraction' ? fraction : part.value).join('')
}

export function financialDisplayMessage({ issue, currency, locale = 'en' }: {
  issue: FinancialIssue; currency: FinancialConfig['currency']; locale?: Locale
}): string {
  return financialMessage('limit' in issue
    ? { ...issue, limit: currencyAmount(issue.limit, currency, locale) }
    : issue, locale)
}

export function previewRuleMessages({ definition, answers, locale = 'en' }: {
  definition: SurveyDefinition; answers: SurveyAnswers; locale?: Locale
}): Record<string, string> {
  const messages = fieldRuleErrors(definition, answers, 'submit', locale)
  const questions = new Map(definition.questions.map(question => [question.id, question]))
  for (const key of resolveSurvey(definition, answers).questionIds) {
    const question = questions.get(baseQuestionId(key))
    if (question?.type !== 'claim' && question?.type !== 'forecast') continue
    const issue = financialIssues(question, answers[key] ?? '')[0]
    if (issue && 'limit' in issue && messages[key] === financialMessage(issue, locale))
      messages[key] = financialDisplayMessage({ issue, currency: question.config.currency, locale })
  }
  return messages
}
