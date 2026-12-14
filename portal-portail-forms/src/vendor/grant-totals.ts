import { calculateBudget, centsText, moneyCents, type BudgetConfig, type BudgetRow } from './grants.js'

export interface BudgetTotal { fiscalYearId: string; currency: string; categoryId?: string; totalCost: string; programFunding: string; otherFunding: string; gap: string; stacking: string; costSharing: string }
function addAmount(sum: bigint | null, value: string) {
  const amount = value === '' ? null : moneyCents(value)
  return sum === null || amount === null ? null : sum + amount
}

function totalText(sum: bigint | null) {
  return sum === null ? '' : centsText(sum)
}

export const budgetTotals = (config: BudgetConfig, rows: BudgetRow[], groupBy: 'year' | 'category' = 'year'): BudgetTotal[] => {
  const groups = new Map<string, { row: BudgetRow; categoryId?: string }[]>()
  for (const row of calculateBudget(config, rows)) {
    const categoryId = groupBy === 'category' ? config.costItems.find(item => item.id === row.costItemId)?.categoryId : undefined
    const groupKey = JSON.stringify([row.fiscalYearId, row.currency, categoryId])
    const group = groups.get(groupKey) ?? []; group.push({ row, categoryId }); groups.set(groupKey, group)
  }
  return [...groups.values()].map(group => {
    let total: bigint | null = BigInt(0)
    let program: bigint | null = BigInt(0)
    let other: bigint | null = BigInt(0)
    let stacking: bigint | null = BigInt(0)
    let costSharing: bigint | null = BigInt(0)
    for (const { row } of group) {
      total = addAmount(total, row.totalCost)
      program = addAmount(program, row.programFunding)
      for (const funding of row.otherFunding) {
        other = addAmount(other, funding.amount)
        const subtype = config.fundingSubtypes.find(option => option.id === funding.subtypeId)
        const type = config.fundingTypes.find(option => option.id === subtype?.typeId)
        if (type?.stacking) stacking = addAmount(stacking, funding.amount)
        if (type?.costSharing) costSharing = addAmount(costSharing, funding.amount)
      }
    }
    const gap = total === null || program === null || other === null ? null : total - program - other
    return { fiscalYearId: group[0]!.row.fiscalYearId, currency: group[0]!.row.currency, categoryId: group[0]!.categoryId,
      totalCost: totalText(total), programFunding: totalText(program), otherFunding: totalText(other), gap: totalText(gap),
      stacking: totalText(stacking), costSharing: totalText(costSharing) }
  })
}
