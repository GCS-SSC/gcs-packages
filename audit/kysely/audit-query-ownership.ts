import type { CompiledQuery, OperationNode } from 'kysely'
import type { AuditOwnership, AuditOwnershipRow } from './audit-ownership'

type Node = Record<string, unknown>
const node = (value: unknown): Node | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Node : undefined
const text = (value: unknown): string | undefined => typeof value === 'string' ? value : undefined
const identifier = (value: unknown) => text(node(value)?.name)
const referenceQualifier = (reference: Node): string | undefined => {
  const table = node(node(reference.table)?.table)
  const name = identifier(table?.identifier)
  const schema = identifier(table?.schema)
  return name && schema ? `${schema}.${name}` : name
}
const scalar = (value: unknown): string | undefined => typeof value === 'string' || typeof value === 'bigint'
  ? String(value)
  : typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : undefined

export const auditWritePredicate = (query: CompiledQuery): { table: string; rows?: AuditOwnershipRow[]; patches?: { column: string | undefined; literal: boolean; value: string | null }[]; reason?: string } | null => {
  const root = node(query.query)
  if (!root || !['UpdateQueryNode', 'DeleteQueryNode'].includes(String(root.kind))) return null
  const froms = node(root.from)?.froms
  const selected = node(root.kind === 'UpdateQueryNode' ? root.table : Array.isArray(froms) ? froms[0] : undefined)
  const target = selected?.kind === 'AliasNode' ? node(selected.node) : selected
  const tableNode = node(target?.table)
  const name = identifier(tableNode?.identifier)
  if (!name) return null
  const table = `${identifier(tableNode?.schema) ?? 'public'}.${name}`
  const alias = identifier(selected?.alias)
  const rows = auditPredicateRows(root.where, alias ? [alias] : [name, table])
  if (!rows) return { table, reason: 'ownership_predicate_limit' }
  const patches = Array.isArray(root.updates)
    ? root.updates.map(value => {
        const update = node(value)
        const column = identifier(node(update?.column)?.column)
        const expression = node(update?.value)
        return { column, literal: expression?.kind === 'ValueNode', value: scalar(expression?.value) ?? null }
      })
    : []
  const candidate = { table, rows, patches }
  return JSON.stringify(candidate).length <= 32768 ? candidate : { table, reason: 'ownership_predicate_limit' }
}

const equalities = (input: unknown, aliases: readonly string[]): Record<string, string> => {
  const current = node(input)
  if (!current) return {}
  if (current.kind === 'WhereNode' || current.kind === 'ParensNode') return equalities(current.where ?? current.node, aliases)
  if (current.kind === 'AndNode') {
    const left = equalities(current.left, aliases)
    const right = equalities(current.right, aliases)
    if (Object.keys(left).some(key => Object.hasOwn(right, key) && left[key] !== right[key])) return {}
    return { ...left, ...right }
  }
  if (current.kind !== 'BinaryOperationNode' || node(current.operator)?.operator !== '=') return {}
  const operands = [node(current.leftOperand), node(current.rightOperand)]
  const left = operands.find(operand => operand?.kind === 'ReferenceNode')
  const right = operands.find(operand => operand?.kind === 'ValueNode')
  if (!left || !right) return {}
  const qualifier = referenceQualifier(left)
  if (qualifier && !aliases.includes(qualifier)) return {}
  const column = identifier(node(left.column)?.column)
  const value = scalar(right.value)
  return column && value !== undefined ? { [column]: value } : {}
}

const ownershipList = (input: unknown, aliases: readonly string[]): { column: string; values: string[] } | undefined => {
  const current = node(input)
  if (!current) return undefined
  if (current.kind === 'WhereNode' || current.kind === 'ParensNode') return ownershipList(current.where ?? current.node, aliases)
  if (current.kind === 'AndNode') return ownershipList(current.left, aliases) ?? ownershipList(current.right, aliases)
  if (current.kind !== 'BinaryOperationNode' || node(current.operator)?.operator !== 'in') return undefined
  const left = node(current.leftOperand)
  const right = node(current.rightOperand)
  if (left?.kind !== 'ReferenceNode' || right?.kind !== 'PrimitiveValueListNode' || !Array.isArray(right.values)) return undefined
  const qualifier = referenceQualifier(left)
  if (qualifier && !aliases.includes(qualifier)) return undefined
  if (!right.values.length || right.values.length > 1000) return undefined
  const column = identifier(node(left.column)?.column)
  const ids = right.values.map(scalar)
  return column && ids.every((id): id is string => id !== undefined) ? { column, values: [...new Set(ids)] } : undefined
}

export const combinedScope = (scopes: AuditOwnership[]): AuditOwnership => {
  if (!scopes.length) return { type: 'unresolved', reason: 'statement_returned_no_ownership' }
  const unresolved = scopes.find(scope => scope.type === 'unresolved')
  if (unresolved) return unresolved
  const first = scopes[0]!
  const sameAudience = scopes.every(scope => scope.type === first.type && (
    scope.type === 'global' || (scope.type === 'agency' && first.type === 'agency' && JSON.stringify(scope.agencyIds) === JSON.stringify(first.agencyIds))
  ))
  return sameAudience ? first : { type: 'global', reason: 'Query spans distinct ownership audiences' }
}

const predicateBranches = (input: unknown): unknown[] | undefined => {
  const current = node(input)
  if (!current) return [input]
  if (current.kind === 'WhereNode' || current.kind === 'ParensNode') return predicateBranches(current.where ?? current.node)
  if (current.kind !== 'AndNode' && current.kind !== 'OrNode') return [input]
  const left = predicateBranches(current.left)
  const right = predicateBranches(current.right)
  if (!left || !right) return undefined
  if (current.kind === 'OrNode') return left.length + right.length <= 32 ? [...left, ...right] : undefined
  if (left.length * right.length > 32) return undefined
  return left.flatMap(leftBranch => right.map(rightBranch => ({ kind: 'AndNode', left: leftBranch, right: rightBranch })))
}

export const auditPredicateRows = (where: unknown, aliases: readonly string[], options: { requireQualified?: boolean } = {}): AuditOwnershipRow[] | undefined => {
  const branches = predicateBranches(where)
  if (!branches) return undefined
  const rows: AuditOwnershipRow[] = []
  for (const branch of branches) {
    const constraints = new Map<string, Set<string>>()
    const collect = (input: unknown): void => {
      const current = node(input)
      if (!current) return
      if (current.kind === 'AndNode') {
        collect(current.left)
        collect(current.right)
        return
      }
      if (current.kind === 'WhereNode' || current.kind === 'ParensNode') {
        collect(current.where ?? current.node)
        return
      }
      if (current.kind !== 'BinaryOperationNode') return
      const operator = node(current.operator)?.operator
      const operands = [node(current.leftOperand), node(current.rightOperand)]
      const reference = operands.find(operand => operand?.kind === 'ReferenceNode')
      const value = operands.find(operand => operand?.kind === 'ValueNode' || operand?.kind === 'PrimitiveValueListNode')
      if (!reference || !value || !['=', 'in'].includes(String(operator))) return
      const qualifier = referenceQualifier(reference)
      if ((!qualifier && options.requireQualified) || (qualifier && !aliases.includes(qualifier))) return
      const column = identifier(node(reference.column)?.column)
      if (!column) return
      const entries = operator === '=' && value.kind === 'ValueNode'
        ? [value.value]
        : operator === 'in' && value.kind === 'PrimitiveValueListNode' && Array.isArray(value.values) ? value.values : []
      const values = entries.map(scalar)
      if (!values.length || values.some(entry => entry === undefined)) return
      const existing = constraints.get(column) ?? new Set<string>()
      for (const entry of values) existing.add(entry!)
      constraints.set(column, existing)
    }
    collect(branch)
    let alternatives: AuditOwnershipRow[] = [{}]
    for (const [column, values] of constraints) {
      if (alternatives.length * values.size + rows.length > 1000) return undefined
      alternatives = alternatives.flatMap(row => [...values].map(value => ({ ...row, [column]: value })))
    }
    rows.push(...alternatives)
    if (rows.length > 1000) return undefined
  }
  return rows
}

export const auditJoinPredicateRows = (where: unknown, aliases: readonly string[], precedingAliases: readonly string[]): Record<string, OperationNode>[] | undefined => {
  const branches = predicateBranches(where)
  if (!branches) return undefined
  const result: Record<string, OperationNode>[] = []
  for (const branch of branches) {
    const literals = auditPredicateRows(branch, aliases, { requireQualified: true })
    if (!literals) return undefined
    const references = new Map<string, OperationNode[]>()
    const collect = (input: unknown): void => {
      const current = node(input)
      if (!current) return
      if (current.kind === 'AndNode') {
        collect(current.left)
        collect(current.right)
        return
      }
      if (current.kind === 'WhereNode' || current.kind === 'ParensNode') {
        collect(current.where ?? current.node)
        return
      }
      if (current.kind !== 'BinaryOperationNode' || node(current.operator)?.operator !== '=') return
      const operands = [node(current.leftOperand), node(current.rightOperand)]
      if (operands.some(operand => operand?.kind !== 'ReferenceNode')) return
      for (const [index, reference] of operands.entries()) {
        const other = operands[1 - index]!
        const qualifier = referenceQualifier(reference!)
        const otherQualifier = referenceQualifier(other)
        const column = identifier(node(reference!.column)?.column)
        if (!column || !qualifier || !aliases.includes(qualifier) || !otherQualifier || !precedingAliases.includes(otherQualifier)) continue
        references.set(column, [...(references.get(column) ?? []), other as unknown as OperationNode])
      }
    }
    collect(branch)
    for (const literal of literals) {
      let rows: Record<string, OperationNode>[] = [Object.fromEntries(Object.entries(literal)
        .map(([column, value]) => [column, { kind: 'ValueNode', value }]))]
      for (const [column, values] of references) {
        const choices = rows[0]![column] ? [rows[0]![column]!, ...values] : values
        if (result.length + rows.length * choices.length > 1000) return undefined
        rows = rows.flatMap(row => choices.map(value => ({ ...row, [column]: value })))
      }
      result.push(...rows)
      if (result.length > 1000) return undefined
    }
  }
  return result
}
