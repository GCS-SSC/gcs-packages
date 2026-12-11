export * from './scopes.js'

type GrantTarget<Subject extends string, Scope> = {
  subject: Subject
  scope: Scope
}

export type AuthorizationGrant<Subject extends string, Action extends string, Scope> =
  GrantTarget<Subject, Scope> & { actions: readonly Action[] }

export function grantAllows<Subject extends string, Action extends string, Scope>(
  grant: AuthorizationGrant<Subject, Action, Scope>,
  required: GrantTarget<NoInfer<Subject>, NoInfer<Scope>> & { action: NoInfer<Action> },
  covers: (grant: Scope, required: Scope) => boolean,
): boolean {
  return grant.subject === required.subject && grant.actions.includes(required.action) && covers(grant.scope, required.scope)
}
