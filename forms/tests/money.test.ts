import { expect, test } from 'bun:test'
import {
  canonicalCurrencyInput, currencyInputError, displayCurrencyInput, formatMoney, invalidCurrencyInput,
  moneyDraftFits, parseMoney, totalMoney
} from '@gcs-ssc-portal-portail/forms/money'

test('keeps exact cents above Number precision and distinguishes blank, invalid, and zero', () => {
  expect(parseMoney('  ')).toEqual({ kind: 'blank' })
  expect(parseMoney('0')).toEqual({ kind: 'valid', cents: 0n })
  expect(parseMoney('1.234')).toEqual({ kind: 'invalid' })
  expect(totalMoney(['9007199254740993.10', '-0.09'])).toEqual({ kind: 'valid', cents: 900719925474099301n })
  expect(totalMoney(['1', ''])).toEqual({ kind: 'blank' })
  expect(totalMoney(['', 'malformed'])).toEqual({ kind: 'invalid' })
  expect(formatMoney('', 'en')).toBe('—')
  expect(formatMoney('-1.01', 'fr', 'USD')).toBe('-1,01 USD')
})

test('rounds localized input at the cent and preserves invalid or legacy drafts', () => {
  expect(canonicalCurrencyInput(' CAD 1,234.565 ', 'en')).toBe('1234.57')
  expect(canonicalCurrencyInput('-1 234,564 EUR', 'fr', 'EUR')).toBe('-1234.56')
  expect(canonicalCurrencyInput('-0,004', 'fr')).toBe('0')
  expect(canonicalCurrencyInput('  ', 'fr')).toBe('')
  const invalid = canonicalCurrencyInput('1,2,3', 'en')
  expect(invalidCurrencyInput(invalid)).toBe(true)
  expect(displayCurrencyInput(invalid, 'en')).toBe('1,2,3')
  expect(moneyDraftFits(invalid, 5)).toBe(true)
  expect(moneyDraftFits(invalid, 4)).toBe(false)
  expect(displayCurrencyInput('2,50', 'fr')).toBe('2,50\u00a0$')
  expect(displayCurrencyInput('-2.50', 'en')).toBe('-$2.50')
  expect(displayCurrencyInput('2.50', 'en', 'USD')).toBe('USD 2.50')
  expect(currencyInputError('en')).toContain('$1,234.56')
  expect(currencyInputError('fr')).toContain('1\u00a0234,56')
})
