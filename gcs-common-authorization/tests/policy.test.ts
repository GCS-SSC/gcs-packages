import { expect, test } from 'bun:test'
import { adminAccessAllowed, portalAccessAllowed, scopeForPortalSubject } from '../src/portal'
import type { PortalSubject } from '../src/portal'

test('Admin grants allow agency operations at the assigned agency only', () => {
  const viewer = { isRoot: false, grant: { agencyId: 'agency-one', role: 'viewer' } } as const
  const editor = { isRoot: false, grant: { agencyId: 'agency-one', role: 'editor' } } as const
  expect(adminAccessAllowed({ action: 'read', agencyId: 'agency-one' }, viewer)).toBe(true)
  expect(adminAccessAllowed({ action: 'write', agencyId: 'agency-one' }, viewer)).toBe(false)
  expect(adminAccessAllowed({ action: 'write', agencyId: 'agency-one' }, editor)).toBe(true)
  expect(adminAccessAllowed({ action: 'read', agencyId: 'agency-two' }, editor)).toBe(false)
  expect(adminAccessAllowed({ action: 'manage-access' }, editor)).toBe(false)
  expect(adminAccessAllowed({ action: 'manage-access' }, { isRoot: true })).toBe(true)
})

test('Only Admin root can read application audit evidence', () => {
  expect(adminAccessAllowed({ action: 'read-audit' }, { isRoot: true })).toBe(true)
  expect(adminAccessAllowed({ action: 'read-audit' }, {
    isRoot: false, grant: { agencyId: 'agency-one', role: 'administrator' },
  })).toBe(false)
})

test('Owner authority and agreement-subject authority are independent', () => {
  const owner = { organizationId: 'org', role: 'owner' } as const
  const subject = { kind: 'agreement', id: 'agreement-1', agencyId: 'agency', subject: 'claim' } satisfies PortalSubject
  const grant = { ...scopeForPortalSubject(subject), role: 'contributor' } as const
  expect(portalAccessAllowed({ action: 'manage-members', organizationId: 'org' }, owner)).toBe(true)
  expect(portalAccessAllowed({ action: 'view', organizationId: 'org', subject }, owner)).toBe(false)
  expect(portalAccessAllowed({ action: 'edit', organizationId: 'org', subject }, owner, grant)).toBe(true)
  expect(portalAccessAllowed({ action: 'submit', organizationId: 'org', subject }, owner, grant)).toBe(false)
  expect(portalAccessAllowed({ action: 'view', organizationId: 'org-2', subject }, owner, grant)).toBe(false)
  for (const denied of [{ ...subject, id: 'agreement-2' }, { ...subject, subject: 'forecast' }, { ...subject, agencyId: 'agency-2' }]) {
    expect(portalAccessAllowed({ action: 'view', organizationId: 'org', subject: denied }, owner, grant)).toBe(false)
  }
})

test('Opportunity grants apply across opportunities for exactly the assigned agency and subject', () => {
  const member = { organizationId: 'org', role: 'member' } as const
  const subject = { kind: 'opportunity', id: 'opp-1', agencyId: 'agency' } satisfies PortalSubject
  const grant = { ...scopeForPortalSubject(subject), role: 'manager' } as const
  expect(portalAccessAllowed({ action: 'submit', organizationId: 'org', subject: { ...subject, id: 'opp-2' } }, member, grant)).toBe(true)
  expect(portalAccessAllowed({ action: 'view', organizationId: 'org', subject: { ...subject, agencyId: 'agency-2' } }, member, grant)).toBe(false)
  expect(portalAccessAllowed({ action: 'manage-members', organizationId: 'org' }, member, grant)).toBe(false)
})

test('each Portal role grants only its prescribed actions for the exact subject', () => {
  const member = { organizationId: 'org', role: 'member' } as const
  const subject = { kind: 'agreement', id: 'agreement-1', agencyId: 'agency' } as const
  const scope = scopeForPortalSubject(subject)
  expect(scope.subject).toBe('agreement')
  expect(portalAccessAllowed({ action: 'member', organizationId: 'org' }, member)).toBe(true)
  expect(portalAccessAllowed({ action: 'member', organizationId: 'another-org' }, member)).toBe(false)
  const matrix = [
    { role: 'viewer', expected: [true, false, false] },
    { role: 'contributor', expected: [true, true, false] },
    { role: 'manager', expected: [true, true, true] }
  ] as const
  for (const { role, expected } of matrix) {
    const actions = (['view', 'edit', 'submit'] as const).map(action =>
      portalAccessAllowed({ action, organizationId: 'org', subject }, member, { ...scope, role }))
    expect(actions).toEqual([...expected])
    expect(portalAccessAllowed({ action: 'view', organizationId: 'org', subject }, member, { ...scope, role, kind: 'opportunity' })).toBe(false)
  }
})
