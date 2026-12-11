# Shared authorization service prototype

`createAuthorizationService` runs an application's typed `AuthorizationPolicy` from credential validation through the authorized result. The application declares a rule for each `access.kind`. It supplies principal and fact loaders, a denial handler, and an authorized resolver. The shared service evaluates the rules.

## Policy contract

| Rule | Required evidence |
| --- | --- |
| `authenticated` | The principal loader returned a validated principal. Its type excludes null and undefined. |
| `fact` | The named fact is present and exactly `true`. Use this for a single relationship or flag, such as a matching assignment or root membership. |
| `grant` | A held grant matches the required subject and action and covers the required scope. `match` selects whether at least one required scope or every required scope needs coverage. Both reject an empty scope list. |
| `all` | Every child rule passes. |
| `any` | At least one child rule passes. |

Fact keys are checked against the app's declared fact types. A grant rule consumes the expanded held grants and the subject, action, and scopes required by the request. Hierarchical scopes use the existing coverage rules. Exact scopes match every tuple field in order and have a distinct scope type. An absent fact fails its rule. An unknown access kind is denied after principal loading.

The service loads the principal first. The principal loader rejects invalid credentials through the app's existing authentication error. The fact loader resolves any resource needed to establish scope and loads the relevant evidence. Only after the rule passes does the service call `resolveAuthorized` for final resource lookup, attribution, or result projection. The service propagates loader and resolver errors, including unexpected errors. The denial handler maps a failed rule to the app's existing response.

`authorize({ event, access })` selects the request evidence source. `authorizeFresh({ event, access, transaction })` passes the caller's transaction to every adapter stage and reruns the check. The service keeps no evidence cache and owns no transaction. The app owns the credentials, database queries, locks, and isolation level. Transaction adapters must use the supplied handle for authorization evidence and must preserve the app's lock order. They may reuse a principal prepared by that exact transaction and request.

## Host

| Check | Rule |
| --- | --- |
| Role-only gate | Grant with the resolved subject, action, and scope. A group of eligible owner scopes may use `match: 'any'` where the current policy allows any of them. |
| Assigned write | All of the current role ceiling and the exact assignment. Compound scope requirements, such as Credit Memo owner and linked Agreements, use `match: 'all'`. |
| Runtime read with approval authority | Any of the inherited owner read grant and the exact approval assignment. |
| Roster management | Independent `manage_assignments` grant for the roster subject and scope. |

`server/api/agreements/[id]/monitor-followup-updates/index.post.ts` checks the Agreement create role at the URL owner's scope before parsing the body or resolving the follow-up. The unresolved owner uses the route's global floor. Inside `executeFreshAuthorizedAgreementWrite`, the caller locks and reloads the principal graph, then acquires the existing extension and owner locks. It resolves the Monitor assignment target and verifies Agreement containment before the exact check. The proposed calls at those two points are:

```ts
await hostAuthorization.authorize({
	event,
	access: { kind: 'role', subject: 'agreement', action: 'create', resolveScope: resolveUrlOwnerScope },
})

await hostAuthorization.authorizeFresh({
	event,
	access: { kind: 'assignedWrite', action: 'create', target: assignmentTarget },
	transaction: trx,
})
```

Here `resolveUrlOwnerScope` represents the route's existing inline resolver. The assigned-write fact loader uses the fresh role grants from `UserAbilities.getGrants()` and loads the exact target assignment and owner through the same transaction. The Host adapter must bind prepared authorization to the originating request and transaction. This lets the later check reuse the graph already locked by the caller. Snapshot reads such as search use the caller's separate snapshot loader. The Host keeps lifecycle, containment, and lock acquisition in the existing transaction owner. The branch order matters for the preliminary 401 and 403, the route's follow-up 400, and the transaction's owner and lifecycle failures. SQL visibility projections and per-attempt approval lookups stay with their current query owners.

## Admin

| Check | Rule |
| --- | --- |
| Identity | Authenticated. |
| Manage access or read audit | Root fact. |
| Agency read or write | Any of root and the matching agency grant. `adminActions` expands the existing role into allowed actions. |
| Integration key | Grant for the requested integration operation from the key's stored operations. Keep agency and connection tied to the key. |

`admin/server/api/v1/business/agencies/[agencyId]/submissions/status.post.ts` checks agency write access before `setSubmissionStatus` validates origin and body. In `admin/server/domain/submissions.ts`, the second check runs after the caller acquires the agency lock and before the Portal publisher writes. The existing `requireAdminAccess` wrapper can map the request to the same policy at both points:

```ts
const access = { kind: 'agency', action: 'write', agencyId } as const
await adminAuthorization.authorize({ event, access })
await adminAuthorization.authorizeFresh({ event, access, transaction: db })
```

The identity loader keeps the session and audit behavior of `requireIdentity`, including the fresh session check. The fact loader reads root status and skips the agency grant query for root and unscoped checks. The authorized resolver reads the agency and projects its source only for agency access. This keeps invalid credentials at 401, a denied grant at 403, and a missing agency at 404 after permission passes. `admin/server/domain/integration.ts` can use the same schema for its `submissions:ack` check inside the caller transaction. The integration loader keeps token parsing, hash lookup, revocation and lock handling, and the two 401 errors. An allowed resolver preserves integration audit attribution and returns key, agency, and connection IDs after the operation grant passes.

## Portal

| Check | Rule |
| --- | --- |
| Identity | Authenticated. |
| Organization member | Membership in the requested organization. |
| Manage members | Owner membership in the requested organization. |
| View, edit, or submit | All of organization membership and an exact subject grant. `portalActions` expands the existing role into allowed actions. |

`portal/server/domain/applicant.ts` looks up publication candidates in the caller transaction and checks each selected candidate through `requireApplicantSubject`. The caller uses the agency resolved from that publication. The access adapter can call:

```ts
await portalAuthorization.authorizeFresh({
	event,
	access: {
		kind: 'subject',
		action,
		organizationId: scope.organizationId,
		subject: {
			kind: scope.subject === 'application' ? 'opportunity' : 'agreement',
			id: scope.contextId,
			agencyId: scope.agencyId,
			subject: scope.subject,
		},
	},
	transaction: db,
})
```

The fact loader skips all membership and grant queries for identity. It loads membership first for the other kinds, and skips the grant query for missing membership and for organization-only checks. Use `scopeForPortalSubject` to normalize the current opportunity and agreement semantics. An exact scope tuple includes organization, agency, kind, and the normalized record ID. The grant subject is matched separately. Opportunity grants use the existing empty record ID. Agreement grants use the agreement ID.

The draft PUT route checks membership before `applicantWrite` verifies origin and parses its payload. Candidate selection catches only 403 and retains the existing 404 for no publication, 403 for publication candidates without access, and 409 for ambiguous permitted candidates. The caller retains that selection loop and its publication reload and locks. The fresh access adapter retains the session lock, membership lock, and subject-grant lock on the same transaction.

The portable examples in [service.test.ts](tests/service.test.ts) exercise the shared rules and adapter ordering. Consumer route and PostgreSQL verification belong to the cutover changes.
