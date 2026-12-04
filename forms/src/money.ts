type Locale = 'en' | 'fr'
export type MoneyDraft = { kind: 'blank' } | { kind: 'invalid' } | { kind: 'valid'; cents: bigint }
export function parseMoney(input: string): MoneyDraft {
  const text = input.trim()
  if (!text) return { kind: 'blank' }
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) return { kind: 'invalid' }
  const negative = text.startsWith('-')
  const [whole = '0', fraction = ''] = text.replace(/^-/, '').split('.')
  return { kind: 'valid', cents: (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) * (negative ? -1n : 1n) }
}
export function totalMoney(inputs: string[]): MoneyDraft {
  let cents = 0n
  let blank = false
  for (const input of inputs) {
    const parsed = parseMoney(input)
    if (parsed.kind === 'invalid') return parsed
    if (parsed.kind === 'blank') blank = true
    else cents += parsed.cents
  }
  return blank ? { kind: 'blank' } : { kind: 'valid', cents }
}
export function formatMoney(input: string, locale: Locale, currency = 'CAD'): string {
  const parsed = parseMoney(input)
  if (parsed.kind !== 'valid') return '—'
  const negative = parsed.cents < 0n
  const absolute = negative ? -parsed.cents : parsed.cents
  const whole = new Intl.NumberFormat(locale === 'fr' ? 'fr-CA' : 'en-CA').format(absolute / 100n)
  const fraction = String(absolute % 100n).padStart(2, '0')
  return locale === 'fr' ? `${negative ? '-' : ''}${whole},${fraction} ${currency}` : `${negative ? '-' : ''}${currency} ${whole}.${fraction}`
}

const invalidCurrencyPrefix = 'invalid-cad:'

export function currencyInputError(locale: Locale, currency = 'CAD'): string {
  const example = displayCurrencyInput('1234.56', locale, currency)
  return locale === 'fr'
    ? `Saisissez un montant comme ${example}.`
    : `Enter an amount like ${example}.`
}

export function invalidCurrencyInput(value: string): boolean {
  return value.startsWith(invalidCurrencyPrefix)
}

export function moneyDraftFits(value: string, limit: number): boolean {
  return value.length <= limit + (invalidCurrencyInput(value) ? invalidCurrencyPrefix.length : 0)
}

export function canonicalCurrencyInput(input: string, locale: Locale, currency = 'CAD'): string {
  const raw = input.trim()
  if (!raw) return ''
  const code = currency.toUpperCase()
  const upper = raw.toUpperCase()
  const currencyText = upper.startsWith(code + ' ') ? raw.slice(code.length).trimStart()
    : upper.endsWith(' ' + code) ? raw.slice(0, -code.length).trimEnd() : raw
  const amount = code === 'CAD' ? currencyText.replace(/^(?:CA\$|\$)\s*|\s*(?:CA\$|\$)$/gi, '') : currencyText
  const pattern = locale === 'fr'
    ? /^(-?)(\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:,(\d+))?$/
    : /^(-?)(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:\.(\d+))?$/
  const parts = pattern.exec(amount)
  if (!parts) {
    if (locale === 'en' && /^-?\d+,\d{4,}$/.test(amount)) return amount.replace(',', '')
    return invalidCurrencyPrefix + raw
  }
  const [, sign, whole, fraction = ''] = parts
  const digits = whole?.replace(/[, \u00a0\u202f]/g, '') ?? '0'
  const cents = BigInt(digits) * 100n + BigInt(fraction.slice(0, 2).padEnd(2, '0'))
    + ((fraction[2] ?? '0') >= '5' ? 1n : 0n)
  const decimals = String(cents % 100n).padStart(2, '0')
  return `${sign === '-' && cents !== 0n ? '-' : ''}${cents / 100n}${decimals === '00' ? '' : `.${decimals}`}`
}

export function displayCurrencyInput(value: string, locale: Locale, currency = 'CAD'): string {
  if (invalidCurrencyInput(value)) return value.slice(invalidCurrencyPrefix.length)
  const canonical = value.replace(',', '.')
  const parsed = parseMoney(canonical)
  if (parsed.kind !== 'valid') return value
  if (currency !== 'CAD') return formatMoney(canonical, locale, currency)
  const negative = parsed.cents < 0n
  const cents = negative ? -parsed.cents : parsed.cents
  const whole = new Intl.NumberFormat(locale === 'fr' ? 'fr-CA' : 'en-CA').format(cents / 100n)
  const fraction = cents % 100n
  const amount = whole + (fraction ? (locale === 'fr' ? ',' : '.') + String(fraction).padStart(2, '0') : '')
  return (negative ? '-' : '') + (locale === 'fr' ? `${amount}\u00a0$` : `$${amount}`)
}
