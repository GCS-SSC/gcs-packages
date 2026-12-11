import { grantAllows } from './grants.js'
import { isAuthorizationScopeCovered } from './scopes.js'
import type { AgencyScope } from './scopes.js'

export const adminRoles = ['viewer', 'editor', 'administrator'] as const
export type AdminRole = typeof adminRoles[number]
export const adminActions: Readonly<Record<AdminRole, readonly ('read' | 'write')[]>> = {
  viewer: ['read'],
  editor: ['read', 'write'],
  administrator: ['read', 'write'],
}

export type AdminAccess =
  | { action: 'identity' | 'manage-access' | 'read-audit' }
  | { action: 'read' | 'write', agencyId: string }

export function adminAccessAllowed(access: AdminAccess, principal: {
  isRoot: boolean
  grant?: { agencyId: string, role: AdminRole }
}): boolean {
  if (access.action === 'identity' || principal.isRoot) return true
  const { grant } = principal
  if (!('agencyId' in access) || !grant) return false
  return grantAllows<'agency', 'read' | 'write', AgencyScope>(
    { subject: 'agency', actions: adminActions[grant.role], scope: { type: 'agency', agencyId: grant.agencyId } },
    { subject: 'agency', action: access.action, scope: { type: 'agency', agencyId: access.agencyId } },
    isAuthorizationScopeCovered,
  )
}

export const integrationOperations = ['context:write', 'submissions:read', 'submissions:ack'] as const
export type IntegrationOperation = typeof integrationOperations[number]

export const portalRoles = ['viewer', 'contributor', 'manager'] as const
export type PortalRole = typeof portalRoles[number]
export type PortalAction = 'view' | 'edit' | 'submit'
export const portalActions: Readonly<Record<PortalRole, readonly PortalAction[]>> = {
  viewer: ['view'],
  contributor: ['view', 'edit'],
  manager: ['view', 'edit', 'submit'],
}
export type MembershipRole = 'owner' | 'member'

export type PortalSubject =
  | { kind: 'opportunity', agencyId: string, id: string, subject?: string }
  | { kind: 'agreement', agencyId: string, id: string, subject?: string }

export type PortalGrantScope = {
  agencyId: string
  kind: PortalSubject['kind']
  recordId: string
  subject: string
}

export type PortalAccess =
  | { action: 'identity' }
  | { action: 'member' | 'manage-members', organizationId: string }
  | { action: PortalAction, organizationId: string, subject: PortalSubject }

export function scopeForPortalSubject(subject: PortalSubject): PortalGrantScope {
  return {
    agencyId: subject.agencyId,
    kind: subject.kind,
    recordId: subject.kind === 'agreement' ? subject.id : '',
    subject: subject.subject ?? (subject.kind === 'agreement' ? 'agreement' : 'application')
  }
}

export function portalAccessAllowed(access: Exclude<PortalAccess, { action: 'identity' }>, membership: {
  organizationId: string
  role: MembershipRole
}, grant?: PortalGrantScope & { role: PortalRole }): boolean {
  if (membership.organizationId !== access.organizationId) return false
  if (access.action === 'member') return true
  if (access.action === 'manage-members') return membership.role === 'owner'
  if (!grant || !('subject' in access)) return false
  const scope = scopeForPortalSubject(access.subject)
  return grantAllows<string, PortalAction, PortalGrantScope>(
    { subject: grant.subject, actions: portalActions[grant.role], scope: grant },
    { subject: scope.subject, action: access.action, scope },
    (held, required) => held.agencyId === required.agencyId && held.kind === required.kind && held.recordId === required.recordId,
  )
}
