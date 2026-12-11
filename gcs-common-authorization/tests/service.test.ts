import { describe, expect, test } from 'bun:test'
import { createAuthorizationService } from '../src/index.js'
import type { AuthorizationPolicy, GrantFact, PolicyGrant, PolicyScope } from '../src/index.js'

const unauthorized = () => { throw new Error('401') }
const forbidden = () => { throw new Error('403') }
const notFound = () => { throw new Error('404') }

describe('shared authorization service', () => {
  test('the service authenticates, evaluates an alternative, then resolves the resource', async () => {
    type Principal = { userId: string; isRoot: boolean }
    type Grant = { agencyId: string; actions: readonly ('read' | 'write')[] }
    type Store = { signedIn: boolean; isRoot: boolean; grant?: Grant; agencyExists: boolean }
    type Access = { kind: 'agency'; request: { agencyId: string; action: 'write' } }
    type Facts = { root: boolean; agencyGrant: GrantFact }
    const request: Store = { signedIn: true, isRoot: false, grant: { agencyId: 'a', actions: ['read', 'write'] }, agencyExists: true }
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
            grants: [{ subject: 'agency', actions: grant.actions, scope: { type: 'agency', agencyId: grant.agencyId } }],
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

    for (const grant of [undefined, { agencyId: 'a', actions: ['read'] }, { agencyId: 'b', actions: ['read', 'write'] }] satisfies (Grant | undefined)[]) {
      const transaction = { signedIn: true, isRoot: false, grant, agencyExists: false }
      await expect(service.authorizeFresh({ event: request, access, transaction })).rejects.toThrow('403')
      expect(calls.splice(0)).toEqual(['identity', 'grant'])
    }

    await expect(service.authorizeFresh({
      event: request, access, transaction: { signedIn: true, isRoot: true, agencyExists: false },
    })).rejects.toThrow('404')
    expect(calls).toEqual(['identity', 'agency'])
  })

  test('the service requires a relationship and a grant that matches every exact scope key', async () => {
    type Access = { kind: 'identity' } | { kind: 'edit'; workspaceId: string; recordId: string }
    type Store = { workspaceId?: string; grant?: PolicyGrant }
    type Facts = { member: boolean; grant: GrantFact }
    const access = { kind: 'edit', workspaceId: 'group-a', recordId: 'record-a' } satisfies Access
    const grant = {
      subject: 'record',
      actions: ['read', 'edit'],
      scope: { type: 'exact', keys: [access.workspaceId, access.recordId] },
    } satisfies PolicyGrant
    const event: Store = { workspaceId: access.workspaceId, grant }
    let membershipReads = 0
    let grantReads = 0
    const policy: AuthorizationPolicy<Store, Access, Store, string, Facts, string> = {
      rules: {
        identity: { kind: 'authenticated' },
        edit: { kind: 'all', rules: [{ kind: 'fact', key: 'member' }, { kind: 'grant', key: 'grant', match: 'all' }] },
      },
      loadPrincipal: () => 'user',
      loadFacts({ access, event, source }) {
        if (access.kind === 'identity') return {}
        membershipReads++
        const { workspaceId, grant } = source.kind === 'transaction' ? source.transaction : event
        if (workspaceId !== access.workspaceId) return { member: false }
        grantReads++
        if (!grant) return { member: true }
        return {
          member: true,
          grant: {
            grants: [grant],
            subject: 'record',
            action: 'edit',
            scopes: [{ type: 'exact', keys: [access.workspaceId, access.recordId] }],
          },
        }
      },
      deny: forbidden,
      resolveAuthorized: ({ principal, facts }) => facts.grant?.subject ?? principal,
    }
    const service = createAuthorizationService(policy)
    expect(await service.authorize({ event, access: { kind: 'identity' } })).toBe('user')
    expect(membershipReads).toBe(0)
    expect(grantReads).toBe(0)
    expect(await service.authorize({ event, access })).toBe('record')
    await expect(service.authorizeFresh({ event, access, transaction: { grant } })).rejects.toThrow('403')
    expect(grantReads).toBe(1)

    for (const transaction of [
      { ...event, grant: undefined },
      { ...event, grant: { ...grant, scope: { type: 'exact', keys: [access.workspaceId, 'other-record'] } } },
      { ...event, grant: { ...grant, subject: 'other-subject' } },
      { ...event, grant: { ...grant, actions: ['read'] } },
    ] satisfies Store[]) {
      await expect(service.authorizeFresh({ event, access, transaction })).rejects.toThrow('403')
    }
    expect(await service.authorizeFresh({ event, access, transaction: event })).toBe('record')
  })

  test('the service loads a fresh principal and assignment from the same caller transaction', async () => {
    type Store = { grants: PolicyGrant[]; assignedId: string; scopes: PolicyScope[] }
    type Access = { kind: 'assigned'; subject: 'record'; action: 'update'; targetId: string }
    type Facts = { assigned: boolean; roleCeiling: GrantFact }
    const scope = { type: 'program', agencyId: 'a', transferPaymentId: 'p' } satisfies PolicyScope
    const access = { kind: 'assigned', subject: 'record', action: 'update', targetId: 'record-a' } satisfies Access
    const request: Store = {
      grants: [{ subject: 'record', actions: ['update'], scope }], assignedId: access.targetId, scopes: [scope],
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
      { ...request, assignedId: 'record-b' },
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
      grants: [{ subject: 'record', actions: ['read'], scope: matchingScope }],
      subject: 'record', action: 'read', scopes: [otherScope, matchingScope],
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
