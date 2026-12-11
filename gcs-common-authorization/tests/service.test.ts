import { describe, expect, test } from 'bun:test'
import { createAuthorizationService } from '../src/index.js'
import type { AuthorizationPolicy, GrantFact, PolicyGrant, PolicyScope } from '../src/index.js'
import { adminActions, portalActions, scopeForPortalSubject } from '../src/portal.js'
import type { AdminAccess, AdminRole, MembershipRole, PortalAccess, PortalGrantScope, PortalRole } from '../src/portal.js'

const unauthorized = () => { throw new Error('401') }
const forbidden = () => { throw new Error('403') }
const notFound = () => { throw new Error('404') }

describe('shared authorization service', () => {
  test('Admin authenticates, permits root or a matching agency grant, then resolves the agency', async () => {
    type Principal = { userId: string; isRoot: boolean }
    type Grant = { agencyId: string; role: AdminRole }
    type Store = { signedIn: boolean; isRoot: boolean; grant?: Grant; agencyExists: boolean }
    type Access = { kind: 'agency'; request: Extract<AdminAccess, { agencyId: string }> }
    type Facts = { root: boolean; agencyGrant: GrantFact }
    const request: Store = { signedIn: true, isRoot: false, grant: { agencyId: 'a', role: 'editor' }, agencyExists: true }
    const calls: string[] = []
    const policy: AuthorizationPolicy<Store, Access, Store, Principal, Facts, string> = {
      rules: {
        agency: { kind: 'any', rules: [{ kind: 'fact', key: 'root' }, { kind: 'grant', key: 'agencyGrant', match: 'all' }] },
      },
      loadPrincipal({ event, source }) {
        calls.push('identity')
        const store = source.kind === 'transaction' ? source.transaction : event
        return store.signedIn ? { userId: 'user', isRoot: store.isRoot } : unauthorized()
      },
      loadFacts({ access, event, source, principal }) {
        if (principal.isRoot) return { root: true }
        calls.push('grant')
        const { grant } = source.kind === 'transaction' ? source.transaction : event
        if (!grant) return { root: false }
        return {
          root: false,
          agencyGrant: {
            grants: [{ subject: 'agency', actions: adminActions[grant.role], scope: { type: 'agency', agencyId: grant.agencyId } }],
            subject: 'agency', action: access.request.action,
            scopes: [{ type: 'agency', agencyId: access.request.agencyId }],
          },
        }
      },
      deny: forbidden,
      resolveAuthorized({ event, source }) {
        calls.push('agency')
        const store = source.kind === 'transaction' ? source.transaction : event
        return store.agencyExists ? 'agency-source' : notFound()
      },
    }
    const service = createAuthorizationService(policy)
    const access = { kind: 'agency', request: { action: 'write', agencyId: 'a' } } satisfies Access
    expect(await service.authorize({ event: request, access })).toBe('agency-source')
    expect(calls.splice(0)).toEqual(['identity', 'grant', 'agency'])

    await expect(service.authorizeFresh({
      event: request, access, transaction: { signedIn: false, isRoot: true, agencyExists: false },
    })).rejects.toThrow('401')
    expect(calls.splice(0)).toEqual(['identity'])

    for (const grant of [undefined, { agencyId: 'a', role: 'viewer' }, { agencyId: 'b', role: 'editor' }] satisfies (Grant | undefined)[]) {
      const transaction = { signedIn: true, isRoot: false, grant, agencyExists: false }
      await expect(service.authorizeFresh({ event: request, access, transaction })).rejects.toThrow('403')
      expect(calls.splice(0)).toEqual(['identity', 'grant'])
    }

    await expect(service.authorizeFresh({
      event: request, access, transaction: { signedIn: true, isRoot: true, agencyExists: false },
    })).rejects.toThrow('404')
    expect(calls).toEqual(['identity', 'agency'])
  })

  test('Portal requires an organization membership and an exact subject grant', async () => {
    type Membership = { organizationId: string; role: MembershipRole }
    type Grant = PortalGrantScope & { role: PortalRole }
    type Store = { membership?: Membership; grant?: Grant }
    type Access =
      | { kind: 'identity' }
      | { kind: 'subject'; request: Extract<PortalAccess, { subject: unknown }> }
    type Facts = { membership: boolean; subjectGrant: GrantFact & { role: PortalRole } }
    const access = {
      kind: 'subject',
      request: {
        action: 'submit', organizationId: 'org',
        subject: { kind: 'agreement', id: 'agreement-a', agencyId: 'a', subject: 'claim' },
      },
    } satisfies Access
    const grant: Grant = { ...scopeForPortalSubject(access.request.subject), role: 'manager' }
    const event: Store = { membership: { organizationId: 'org', role: 'owner' }, grant }
    let membershipReads = 0
    let grantReads = 0
    const policy: AuthorizationPolicy<Store, Access, Store, string, Facts, string> = {
      rules: {
        identity: { kind: 'authenticated' },
        subject: { kind: 'all', rules: [{ kind: 'fact', key: 'membership' }, { kind: 'grant', key: 'subjectGrant', match: 'all' }] },
      },
      loadPrincipal: () => 'user',
      loadFacts({ access, event, source }) {
        if (access.kind === 'identity') return {}
        membershipReads++
        const { membership, grant } = source.kind === 'transaction' ? source.transaction : event
        if (membership?.organizationId !== access.request.organizationId) return { membership: false }
        grantReads++
        if (!grant) return { membership: true }
        const scope = scopeForPortalSubject(access.request.subject)
        return {
          membership: true,
          subjectGrant: {
            grants: [{
              subject: grant.subject, actions: portalActions[grant.role],
              scope: { type: 'exact', keys: [membership.organizationId, grant.agencyId, grant.kind, grant.recordId] },
            }],
            subject: scope.subject, action: access.request.action,
            scopes: [{ type: 'exact', keys: [access.request.organizationId, scope.agencyId, scope.kind, scope.recordId] }],
            role: grant.role,
          },
        }
      },
      deny: forbidden,
      resolveAuthorized: ({ principal, facts }) => facts.subjectGrant?.role ?? principal,
    }
    const service = createAuthorizationService(policy)
    expect(await service.authorize({ event, access: { kind: 'identity' } })).toBe('user')
    expect(membershipReads).toBe(0)
    expect(grantReads).toBe(0)
    expect(await service.authorize({ event, access })).toBe('manager')
    await expect(service.authorizeFresh({ event, access, transaction: { grant } })).rejects.toThrow('403')
    expect(grantReads).toBe(1)

    for (const transaction of [
      { ...event, grant: undefined },
      { ...event, grant: { ...grant, recordId: 'agreement-b' } },
      { ...event, grant: { ...grant, subject: 'report' } },
      { ...event, grant: { ...grant, role: 'contributor' } },
    ] satisfies Store[]) {
      await expect(service.authorizeFresh({ event, access, transaction })).rejects.toThrow('403')
    }
    expect(await service.authorizeFresh({ event, access, transaction: event })).toBe('manager')
  })

  test('Host combines a fresh role ceiling with the exact assignment from the same caller transaction', async () => {
    type Store = { grants: PolicyGrant[]; assignedId: string; scopes: PolicyScope[] }
    type Access = { kind: 'assigned'; subject: 'agreement'; action: 'update'; targetId: string }
    type Facts = { assigned: boolean; roleCeiling: GrantFact }
    const scope = { type: 'program', agencyId: 'a', transferPaymentId: 'p' } satisfies PolicyScope
    const access = { kind: 'assigned', subject: 'agreement', action: 'update', targetId: 'agreement-a' } satisfies Access
    const request: Store = {
      grants: [{ subject: 'agreement', actions: ['update'], scope }], assignedId: access.targetId, scopes: [scope],
    }
    const observed: Store[] = []
    const policy: AuthorizationPolicy<Store, Access, Store, PolicyGrant[], Facts, string> = {
      rules: {
        assigned: { kind: 'all', rules: [{ kind: 'fact', key: 'assigned' }, { kind: 'grant', key: 'roleCeiling', match: 'all' }] },
      },
      async loadPrincipal({ event, source }) {
        const store = source.kind === 'transaction' ? source.transaction : event
        observed.push(store)
        return store.grants
      },
      async loadFacts({ event, access, source, principal }) {
        const store = source.kind === 'transaction' ? source.transaction : event
        observed.push(store)
        return {
          assigned: store.assignedId === access.targetId,
          roleCeiling: { grants: principal, subject: access.subject, action: access.action, scopes: store.scopes },
        }
      },
      deny: forbidden,
      resolveAuthorized: ({ access }) => access.targetId,
    }
    const service = createAuthorizationService(policy)
    expect(await service.authorize({ event: request, access })).toBe(access.targetId)
    for (const transaction of [
      { ...request, grants: [] },
      { ...request, assignedId: 'agreement-b' },
      { ...request, scopes: [] },
      { ...request, scopes: [scope, { ...scope, transferPaymentId: 'other' }] },
    ] satisfies Store[]) {
      observed.length = 0
      await expect(service.authorizeFresh({ event: request, access, transaction })).rejects.toThrow('403')
      expect(observed).toHaveLength(2)
      expect(observed[0]).toBe(transaction)
      expect(observed[1]).toBe(transaction)
    }
    const transaction = { ...request }
    expect(await service.authorizeFresh({ event: request, access, transaction })).toBe(access.targetId)
  })

  test('a grant rule can require one eligible scope or every scope', async () => {
    type Access = { kind: 'anyScope' | 'allScopes' }
    type Facts = { role: GrantFact }
    const matchingScope = { type: 'agency', agencyId: 'a' } satisfies PolicyScope
    const otherScope = { type: 'agency', agencyId: 'b' } satisfies PolicyScope
    const role: GrantFact = {
      grants: [{ subject: 'agreement', actions: ['read'], scope: matchingScope }],
      subject: 'agreement', action: 'read', scopes: [otherScope, matchingScope],
    }
    const policy: AuthorizationPolicy<GrantFact, Access, object, string, Facts, string> = {
      rules: {
        anyScope: { kind: 'grant', key: 'role', match: 'any' },
        allScopes: { kind: 'grant', key: 'role', match: 'all' },
      },
      loadPrincipal: () => 'user',
      loadFacts: ({ event }) => ({ role: event }),
      deny: forbidden,
      resolveAuthorized: ({ principal }) => principal,
    }
    const service = createAuthorizationService(policy)
    expect(await service.authorize({ event: role, access: { kind: 'anyScope' } })).toBe('user')
    await expect(service.authorize({ event: role, access: { kind: 'allScopes' } })).rejects.toThrow('403')
    await expect(service.authorize({
      event: { ...role, scopes: [] }, access: { kind: 'anyScope' },
    })).rejects.toThrow('403')
    await expect(service.authorize({
      event: { ...role, scopes: [{ type: 'exact', keys: ['a'] }] }, access: { kind: 'anyScope' },
    })).rejects.toThrow('403')
  })

  test('a missing or inherited required fact cannot satisfy a nested alternative', async () => {
    type Access = { kind: 'manage' }
    type Facts = { root: boolean; owner: boolean; assigned: boolean }
    const policy: AuthorizationPolicy<Partial<Facts>, Access, object, string, Facts, string> = {
      rules: {
        manage: {
          kind: 'any',
          rules: [
            { kind: 'fact', key: 'root' },
            { kind: 'all', rules: [{ kind: 'fact', key: 'owner' }, { kind: 'fact', key: 'assigned' }] },
          ],
        },
      },
      loadPrincipal: () => 'user',
      loadFacts: ({ event }) => event,
      deny: forbidden,
      resolveAuthorized: ({ principal }) => principal,
    }
    const service = createAuthorizationService(policy)
    const access = { kind: 'manage' } satisfies Access
    for (const event of [{}, { owner: true }, { assigned: true }, { __proto__: { root: true } }]) {
      await expect(service.authorize({ event, access })).rejects.toThrow('403')
    }
    expect(await service.authorize({ event: { root: true }, access })).toBe('user')
    expect(await service.authorize({ event: { owner: true, assigned: true }, access })).toBe('user')
  })

  test('an authenticated rule rejects a principal loader that returns null', async () => {
    const service = createAuthorizationService({
      rules: { identity: { kind: 'authenticated' } },
      // @ts-expect-error A principal loader must reject unauthenticated calls instead of returning null.
      loadPrincipal: () => null,
      loadFacts() { throw new Error('fact loader must not run') },
      deny: forbidden,
      resolveAuthorized() { throw new Error('authorized resolver must not run') },
    })
    await expect(service.authorize({ event: undefined, access: { kind: 'identity' } }))
      .rejects.toThrow('Authorization principal loader must return a validated principal')
  })

  test('loader and authorized resolver errors propagate without reclassification', async () => {
    const failure = new Error('database failure')
    const policy: AuthorizationPolicy<void, { kind: 'read' }, object, number, { found: boolean }, number> = {
      rules: { read: { kind: 'fact', key: 'found' } },
      loadPrincipal: () => 1,
      loadFacts: () => ({ found: true }),
      deny: forbidden,
      resolveAuthorized: () => { throw failure },
    }
    const service = createAuthorizationService(policy)
    const check = { event: undefined, access: { kind: 'read' } } satisfies Parameters<typeof service.authorize>[0]
    await expect(service.authorize(check)).rejects.toBe(failure)

    const loaderFailure = createAuthorizationService({
      ...policy,
      loadFacts() { throw failure },
    })
    await expect(loaderFailure.authorize(check)).rejects.toBe(failure)
  })
})
