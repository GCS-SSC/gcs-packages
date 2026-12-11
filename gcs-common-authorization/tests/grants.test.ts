import { expect, test } from 'bun:test'
import { grantAllows, isAuthorizationScopeCovered } from '../src/index'
import type { AuthorizationGrant, AuthorizationScope } from '../src/index'

const globalScope = { type: 'global' } as const
const agency = { type: 'agency', agencyId: 'a' } as const
const otherAgency = { type: 'agency', agencyId: 'b' } as const
const program = { type: 'program', agencyId: 'a', transferPaymentId: 'p' } as const
const agreement: AuthorizationScope = {
  type: 'entity', agencyId: 'a', path: [{ type: 'transfer_payment', id: 'p' }, { type: 'agreement', id: 'x' }],
}
const payment: AuthorizationScope = {
  ...agreement, path: [...agreement.path, { type: 'payment', id: 'y' }],
}

test('a grant requires the requested subject, action and covered scope', () => {
  const grant: AuthorizationGrant<string, string, AuthorizationScope> = {
    subject: 'agreement', actions: ['read'], scope: program,
  }
  const allows = (subject: string, action: string, scope: AuthorizationScope) =>
    grantAllows(grant, { subject, action, scope }, isAuthorizationScopeCovered)

  expect(allows('agreement', 'read', agreement)).toBe(true)
  expect(allows('agreement', 'write', agreement)).toBe(false)
  expect(allows('applicant_recipient', 'read', agreement)).toBe(false)
  expect(allows('agreement', 'read', { ...agreement, agencyId: 'b' })).toBe(false)
})

test('hierarchical coverage never expands a child grant to a parent or another owner', () => {
  const cases = [
    [globalScope, payment, true],
    [agency, globalScope, false],
    [agency, otherAgency, false],
    [agency, payment, true],
    [program, program, true],
    [program, { ...program, transferPaymentId: 'other' }, false],
    [program, agency, false],
    [program, { ...agreement, agencyId: 'b' }, false],
    [program, { ...agreement, path: [{ type: 'agreement', id: 'p' }] }, false],
    [program, { ...agreement, path: [] }, false],
    [agreement, program, false],
    [agreement, payment, true],
    [agreement, { ...payment, agencyId: 'b' }, false],
    [agreement, { ...payment, path: [{ type: 'transfer_payment', id: 'p' }, { type: 'agreement', id: 'other' }] }, false],
    [payment, agreement, false],
  ] satisfies [AuthorizationScope, AuthorizationScope, boolean][]

  for (const [held, required, expected] of cases) {
    expect(isAuthorizationScopeCovered(held, required)).toBe(expected)
  }
})
