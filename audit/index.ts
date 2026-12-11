import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'

const requestIds = new WeakMap<object, string>()
const actors = new WeakMap<object, string>()

export function auditRequestId(request: object) {
  let id = requestIds.get(request)
  if (!id) {
    id = randomUUID()
    requestIds.set(request, id)
  }
  return id
}

export function auditActor(request: object, actorId?: string) {
  if (actorId !== undefined) actors.set(request, actorId)
  return actors.get(request)
}

export async function attributeTransaction(db: PoolClient, request: object, actorId: string) {
  await db.query(
    "SELECT set_config('app.audit_actor_id', $1, true), set_config('app.audit_request_id', $2, true)",
    [actorId, auditRequestId(request)],
  )
}

export async function inheritTransactionAttribution(source: PoolClient, target: PoolClient) {
  const { rows } = await source.query<{ actor: string | null; request: string | null }>(
    "SELECT current_setting('app.audit_actor_id', true) AS actor, current_setting('app.audit_request_id', true) AS request",
  )
  const context = rows[0]
  if (!context?.actor || !context.request) return
  await target.query(
    "SELECT set_config('app.audit_actor_id', $1, true), set_config('app.audit_request_id', $2, true)",
    [context.actor, context.request],
  )
}
