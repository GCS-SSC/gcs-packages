export const adminRoles = ['viewer', 'editor', 'administrator'] as const
export type AdminRole = typeof adminRoles[number]

export type AdminAccess =
  | { action: 'identity' | 'manage-access' | 'read-audit' }
  | { action: 'read' | 'write', agencyId: string }

export function adminAccessAllowed(access: AdminAccess, principal: {
  isRoot: boolean
  grant?: { agencyId: string, role: AdminRole }
}): boolean {
  if (access.action === 'identity' || principal.isRoot) return true
  const { grant } = principal
  if (!('agencyId' in access) || !grant || grant.agencyId !== access.agencyId) return false
  return access.action === 'read' || grant.role !== 'viewer'
}

export const integrationOperations = ['context:write', 'submissions:read', 'submissions:ack'] as const
export type IntegrationOperation = typeof integrationOperations[number]

export const portalRoles = ['viewer', 'contributor', 'manager'] as const
export type PortalRole = typeof portalRoles[number]
export type PortalAction = 'view' | 'edit' | 'submit'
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
  if (scope.agencyId !== grant.agencyId || scope.kind !== grant.kind
    || scope.recordId !== grant.recordId || scope.subject !== grant.subject) return false
  if (access.action === 'view') return true
  if (access.action === 'edit') return grant.role !== 'viewer'
  return grant.role === 'manager'
}
