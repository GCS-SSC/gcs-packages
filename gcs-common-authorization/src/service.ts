import { grantAllows } from './grants.js'
import type { AuthorizationGrant } from './grants.js'
import { isAuthorizationScopeCovered } from './scopes.js'
import type { AuthorizationScope } from './scopes.js'

type Awaitable<T> = T | Promise<T>

export type AuthorizationSource<Transaction> =
  | { kind: 'request' }
  | { kind: 'transaction'; transaction: Transaction }

export type PolicyScope = AuthorizationScope | { type: 'exact'; keys: readonly [string, ...string[]] }
export type PolicyGrant = AuthorizationGrant<string, string, PolicyScope>

export type GrantFact = {
  grants: readonly PolicyGrant[]
  subject: string
  action: string
  scopes: readonly PolicyScope[]
}

type Fact = boolean | GrantFact

type FactKey<Facts, Value extends Fact> = {
  [Key in keyof Facts]: Facts[Key] extends Value ? Key : never
}[keyof Facts]

export type PolicyRule<Facts> =
  | { kind: 'authenticated' }
  | { kind: 'fact'; key: FactKey<Facts, boolean> }
  | { kind: 'grant'; key: FactKey<Facts, GrantFact>; match: 'all' | 'any' }
  | { kind: 'all' | 'any'; rules: readonly [PolicyRule<Facts>, ...PolicyRule<Facts>[]] }

type Check<Event, Access, Transaction> = {
  event: Event
  access: Access
  source: AuthorizationSource<Transaction>
}

export type AuthorizationPolicy<
  Event, Access extends { kind: string }, Transaction, Principal extends NonNullable<unknown>,
  Facts extends Record<keyof Facts, Fact>, Result
> = {
  rules: Readonly<Record<Access['kind'], PolicyRule<Facts>>>
  loadPrincipal(check: Check<Event, Access, Transaction>): Awaitable<Principal>
  loadFacts(check: Check<Event, Access, Transaction> & { principal: Principal }): Awaitable<Partial<Facts>>
  deny(check: Check<Event, Access, Transaction>): Awaitable<never>
  resolveAuthorized(
    check: Check<Event, Access, Transaction> & { principal: Principal; facts: Partial<Facts> }
  ): Awaitable<Result>
}

function coversScope(granted: PolicyScope, required: PolicyScope): boolean {
  if (granted.type === 'exact' || required.type === 'exact') {
    return granted.type === 'exact' && required.type === 'exact'
      && granted.keys.length > 0 && granted.keys.length === required.keys.length
      && granted.keys.every((key, index) => key === required.keys[index])
  }
  return isAuthorizationScopeCovered(granted, required)
}

function evaluateGrant(fact: Fact | undefined, match: 'all' | 'any'): boolean {
  if (fact === undefined || typeof fact === 'boolean' || fact.scopes.length === 0) return false

  const allowsScope = (scope: PolicyScope) =>
    fact.grants.some(grant => grantAllows(grant, { action: fact.action, subject: fact.subject, scope }, coversScope))

  switch (match) {
    case 'all': return fact.scopes.every(allowsScope)
    case 'any': return fact.scopes.some(allowsScope)
    default: return false
  }
}

function evaluateRule<Facts extends Record<keyof Facts, Fact>>(
  rule: PolicyRule<Facts>,
  facts: Partial<Facts>
): boolean {
  switch (rule.kind) {
    case 'authenticated': return true
    case 'fact': return Object.hasOwn(facts, rule.key) && facts[rule.key] === true
    case 'grant': return Object.hasOwn(facts, rule.key) && evaluateGrant(facts[rule.key], rule.match)
    case 'all': return rule.rules.length > 0 && rule.rules.every(child => evaluateRule(child, facts))
    case 'any': return rule.rules.some(child => evaluateRule(child, facts))
  }
}

export function createAuthorizationService<
  Event, Access extends { kind: string }, Transaction, Principal extends NonNullable<unknown>,
  Facts extends Record<keyof Facts, Fact>, Result
>(
  policy: AuthorizationPolicy<Event, Access, Transaction, Principal, Facts, Result>
) {
  const rules: Readonly<Partial<Record<string, PolicyRule<Facts>>>> = policy.rules

  async function run(check: Check<Event, Access, Transaction>): Promise<Result> {
    const principal = await policy.loadPrincipal(check)
    if (principal === null || principal === undefined) throw new TypeError('Authorization principal loader must return a validated principal')
    const { kind } = check.access
    const rule = Object.hasOwn(rules, kind) ? rules[kind] : undefined
    if (!rule) return policy.deny(check)
    const facts = await policy.loadFacts({ ...check, principal })
    if (!evaluateRule(rule, facts)) return policy.deny(check)
    return policy.resolveAuthorized({ ...check, principal, facts })
  }

  return {
    authorize: ({ event, access }: { event: Event; access: Access }) =>
      run({ event, access, source: { kind: 'request' } }),
    authorizeFresh: ({ event, access, transaction }: { event: Event; access: Access; transaction: Transaction }) =>
      run({ event, access, source: { kind: 'transaction', transaction } }),
  }
}
