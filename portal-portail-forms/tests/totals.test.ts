import { expect, test } from 'bun:test'
import { budgetTotals, emptyBudgetConfig, emptyClaimAnswer, emptyFinancialConfig, financialTotal, newBudgetRow } from '@gcs-ssc-portal-portail/forms'

test('claim totals preserve cents and require an amount for each row', () => {
  const question = { type: 'claim', required: true, config: emptyFinancialConfig() } as const
  const answer = emptyClaimAnswer()
  expect(financialTotal(question, JSON.stringify(answer))).toBeNull()
  answer.rows.push({ id: 'r_1', categoryId: 'a', subsectionId: 'b', description: 'Fees', amount: '12,01' })
  expect(financialTotal(question, JSON.stringify(answer))).toBe('12.01')
  for (const amount of ['', '1.234']) {
    const row = { id: 'r_2', categoryId: 'a', subsectionId: 'b', description: 'Travel', amount }
    expect(financialTotal(question, JSON.stringify({ ...answer, rows: [...answer.rows, row] }))).toBeNull()
  }
})

test('forecast totals require the configured number of periods including zeroes', () => {
  const config = emptyFinancialConfig()
  config.cadence = 'quarterly'
  const question = { type: 'forecast', required: true, config } as const
  const raw = JSON.stringify({ version: 1, rows: [{ categoryId: 'a', subsectionId: 'b', amounts: ['0', '1', '0', '0.05'] }] })
  expect(financialTotal(question, raw)).toBe('1.05')
  config.cadence = 'monthly'
  expect(financialTotal(question, raw)).toBeNull()
})

test('budget totals keep different currencies and fiscal years separate', () => {
  const config = emptyBudgetConfig()
  config.currencies = ['CAD', 'USD']
  const first = { ...newBudgetRow('r_1', config), fiscalYearId: 'year1', totalCost: '1.01' }
  const totals = budgetTotals(config, [
    first,
    { ...first, id: 'r_2', totalCost: '2.02' },
    { ...first, id: 'r_3', currency: 'USD' },
    { ...first, id: 'r_4', fiscalYearId: 'year2' },
  ])
  expect(totals.map(row => [row.fiscalYearId, row.currency, row.totalCost])).toEqual([
    ['year1', 'CAD', '3.03'], ['year1', 'USD', '1.01'], ['year2', 'CAD', '1.01'],
  ])
})

test('incomplete budget amounts suppress only dependent totals in their group', () => {
  const config = emptyBudgetConfig()
  const label = { en: 'Community', fr: 'Collectivité' }
  config.fundingTypes = [{ id: 'local', label, stacking: true, costSharing: false }]
  config.fundingSubtypes = [{ id: 'town', label, typeId: 'local' }]
  const row = { ...newBudgetRow('r_1', config), programFunding: '20.25' }
  const complete = { ...row, id: 'r_2', totalCost: '30', programFunding: '0' }
  expect(budgetTotals(config, [row, complete, { ...complete, id: 'r_3', currency: 'USD' }])).toMatchObject([
    { totalCost: '', programFunding: '20.25', gap: '' },
    { totalCost: '30.00', programFunding: '0.00', gap: '30.00' },
  ])
  row.totalCost = '0'
  expect(budgetTotals(config, [row])[0]).toMatchObject({ totalCost: '0.00', gap: '-20.25' })
  row.programFunding = ''
  expect(budgetTotals(config, [row], 'category')[0]).toMatchObject({ totalCost: '0.00', programFunding: '', gap: '' })
  complete.otherFunding.push({ id: 'r_4', subtypeId: 'town', amount: '', description: label })
  expect(budgetTotals(config, [complete])[0]).toMatchObject({ otherFunding: '', stacking: '', costSharing: '0.00', gap: '' })
  complete.otherFunding[0]!.amount = '0'
  expect(budgetTotals(config, [complete])[0]).toMatchObject({ otherFunding: '0.00', stacking: '0.00', gap: '30.00' })
})
