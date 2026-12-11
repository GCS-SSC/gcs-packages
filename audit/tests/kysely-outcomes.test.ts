import { readFile } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CompiledQuery, Kysely, PostgresDialect, sql, type Dialect } from 'kysely'
import { Pool } from 'pg'
import nodeProcess from 'node:process'
import { KyselyPGlite } from 'kysely-pglite'
import { createAuditDialect, withoutAuditCapture, type AuditControl } from '../kysely'
import type { AccessEvidence } from '../kysely'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const databases: Kysely<unknown>[] = []
afterEach(async () => {
  for (const db of databases.splice(0)) await db.destroy()
  vi.restoreAllMocks()
})

const setup = async (dialect: Dialect) => {
  const raw = dialect.createDriver()
  vi.spyOn(dialect, 'createDriver').mockReturnValue(raw)
  const events: AccessEvidence[] = []
  const control: AuditControl = {
    enabled: true,
    identity: () => ({ actorUserId: null, actorKind: 'system', requestId: null, protected: false }),
    report: () => {},
    persistAccess: async batch => { events.push(...batch) }
  }
  const db = new Kysely({ dialect: createAuditDialect(dialect, true, control) })
  databases.push(db)
  await sql`CREATE TEMP TABLE fixture (value integer PRIMARY KEY)`.execute(db)
  await control.flush?.()
  events.length = 0
  const rollback = vi.spyOn(raw, 'rollbackTransaction')
  const physicalRelease = raw.releaseConnection.bind(raw)
  const release = vi.spyOn(raw, 'releaseConnection')
  const rows = async () => {
    const connection = await raw.acquireConnection()
    try {
      return (await connection.executeQuery<{ value: number }>(CompiledQuery.raw('SELECT value FROM fixture ORDER BY value'))).rows
    } finally {
      await raw.releaseConnection(connection)
    }
  }
  return { db, raw, control, events, rollback, release, physicalRelease, rows }
}

const postgresUrl = nodeProcess.env.AUDIT_TEST_POSTGRES_URL
const engines: { name: string; createDialect: () => Dialect; skip: boolean }[] = [
  { name: 'PGlite', createDialect: () => new KyselyPGlite().dialect, skip: false },
  { name: 'PostgreSQL', createDialect: () => new PostgresDialect({ pool: new Pool({ connectionString: postgresUrl, max: 1 }) }), skip: !postgresUrl },
]

for (const { name, createDialect, skip } of engines) {
  describe.skipIf(skip)(name, () => {
    it('persists UUID query IDs and preserves supplied identities in the host access table', async () => {
      const reported: Record<string, unknown>[] = []
      const control: AuditControl = {
        enabled: true,
        identity: () => ({
          actorUserId: 'external-actor', actorKind: 'user', requestId: 'external-request', protected: true,
        }),
        report: event => { reported.push(event) },
      }
      const db = new Kysely({ dialect: createAuditDialect(createDialect(), true, control) })
      databases.push(db)
      const fixture = await readFile(new URL('./fixtures/host-access-event.sql', import.meta.url), 'utf8')
      await withoutAuditCapture(() => db.transaction().execute(async transaction => {
        for (const statement of fixture.split(';').map(part => part.trim()).filter(Boolean)) {
          await sql.raw(statement).execute(transaction)
        }
      }))
      try {
        const query = await sql<{ id: string; transaction_id: string }>`
          SELECT current_setting('app.audit_query_id') AS id,
                 current_setting('app.audit_transaction_id') AS transaction_id
        `.execute(db)
        await control.flush?.()
        expect(reported).not.toContainEqual(expect.objectContaining({ event: 'audit.access_dropped' }))
        const persisted = await withoutAuditCapture(() => sql<{ id: string; transaction_id: string; request_id: string; actor_user_id: string }>`
          SELECT id, transaction_id, request_id, actor_user_id FROM audit.access_event
        `.execute(db))
        expect(persisted.rows).toEqual([{
          ...query.rows[0], request_id: 'external-request', actor_user_id: 'external-actor',
        }])
        expect(persisted.rows[0]?.id).toMatch(uuid)
        expect(persisted.rows[0]?.transaction_id).toMatch(uuid)
      } finally {
        await withoutAuditCapture(() => db.transaction().execute(async transaction => {
          await sql`DROP TABLE audit.access_event`.execute(transaction)
          await sql`DROP SCHEMA audit`.execute(transaction)
        }))
      }
    })

    it('attributes statements on the leased connection and waits for the request to finish', async () => {
      const { db, control, events, rows } = await setup(createDialect())
      const request = { complete: false }
      control.accessRequest = () => request
      control.identity = () => ({
        actorUserId: 'fixture-user', actorKind: 'user', requestId: 'fixture-request', protected: true,
      })

      const attribution = await db.transaction().execute(async transaction => {
        await sql`INSERT INTO fixture VALUES (42)`.execute(transaction)
        return await sql<{ actor: string; request: string }>`
          SELECT current_setting('app.audit_actor_user_id') AS actor,
                 current_setting('app.audit_request_id') AS request
        `.execute(transaction)
      })

      expect(attribution.rows).toEqual([{ actor: 'fixture-user', request: 'fixture-request' }])
      expect(await rows()).toEqual([{ value: 42 }])
      await control.flush?.()
      expect(events).toEqual([])

      request.complete = true
      await control.flush?.()
      expect(events).toHaveLength(2)
      for (const event of events) {
        expect(event).toMatchObject({
          actor_user_id: 'fixture-user', request_id: 'fixture-request',
          outcome: 'success', transaction_outcome: 'committed',
        })
      }
      expect(new Set(events.map(event => event.transaction_id)).size).toBe(1)
    })

    it('records acknowledged standalone commit and releases exactly once', async () => {
      const { db, control, events, rollback, release, rows } = await setup(createDialect())
      await sql`INSERT INTO fixture VALUES (42)`.execute(db)
      expect(release).toHaveBeenCalledTimes(1)
      expect(rollback).not.toHaveBeenCalled()
      await control.flush?.()
      expect(events).toMatchObject([{ outcome: 'success', transaction_outcome: 'committed' }])
      expect(await rows()).toEqual([{ value: 42 }])
    })

    it('records rollback only after a pre-commit statement failure and acknowledged rollback', async () => {
      const { db, control, events, rollback, release, rows } = await setup(createDialect())
      await expect(sql`INSERT INTO fixture VALUES (42), (42)`.execute(db)).rejects.toMatchObject({ code: '23505' })
      expect(rollback).toHaveBeenCalledTimes(1)
      expect(release).toHaveBeenCalledTimes(1)
      await control.flush?.()
      expect(events).toMatchObject([{ outcome: 'failed', transaction_outcome: 'rolled_back', error_code: '23505' }])
      expect(await rows()).toEqual([])
    })

    it('does not invent rollback when standalone BEGIN rejects', async () => {
      const { db, raw, control, events, rollback, release, rows } = await setup(createDialect())
      const failure = new Error('BEGIN rejected')
      vi.spyOn(raw, 'beginTransaction').mockRejectedValueOnce(failure)
      await expect(sql`INSERT INTO fixture VALUES (42)`.execute(db)).rejects.toBe(failure)
      expect(rollback).not.toHaveBeenCalled()
      expect(release).toHaveBeenCalledTimes(1)
      await control.flush?.()
      expect(events).toMatchObject([{ outcome: 'failed', transaction_outcome: 'pending' }])
      expect(await rows()).toEqual([])
    })

    it.each(['before', 'after'] as const)('retains pending on rejected COMMIT %s real engine completion despite acknowledged cleanup', async boundary => {
      const { db, raw, control, events, rollback, release, rows } = await setup(createDialect())
      const commit = raw.commitTransaction.bind(raw)
      const failure = new Error('COMMIT acknowledgement unavailable')
      vi.spyOn(raw, 'commitTransaction').mockImplementationOnce(async connection => {
        if (boundary === 'after') await commit(connection)
        throw failure
      })
      await expect(sql`INSERT INTO fixture VALUES (42)`.execute(db)).rejects.toBe(failure)
      expect(rollback).toHaveBeenCalledTimes(1)
      expect(release).toHaveBeenCalledTimes(1)
      await control.flush?.()
      expect(events).toMatchObject([{ outcome: 'success', transaction_outcome: 'pending' }])
      expect(await rows()).toEqual(boundary === 'after' ? [{ value: 42 }] : [])
    })

    it.each(['statement', 'commit'] as const)('retains pending and existing cleanup-error precedence after %s failure plus failed rollback', async stage => {
      const { db, raw, control, events, rollback, release, rows } = await setup(createDialect())
      if (stage === 'commit') vi.spyOn(raw, 'commitTransaction').mockRejectedValueOnce(new Error('COMMIT unavailable'))
      const rollbackFailure = new Error('ROLLBACK unavailable')
      rollback.mockRejectedValueOnce(rollbackFailure)
      const mutation = stage === 'statement'
        ? sql`INSERT INTO fixture VALUES (42), (42)`.execute(db)
        : sql`INSERT INTO fixture VALUES (42)`.execute(db)
      await expect(mutation).rejects.toBe(rollbackFailure)
      expect(rollback).toHaveBeenCalledTimes(1)
      expect(release).toHaveBeenCalledTimes(1)
      await control.flush?.()
      expect(events).toHaveLength(1)
      expect(events[0]?.transaction_outcome).toBe('pending')
      const connection = await raw.acquireConnection()
      await raw.rollbackTransaction(connection)
      await raw.releaseConnection(connection)
      expect(await rows()).toEqual([])
    })

    it('preserves confirmed commit evidence when physical release rejects', async () => {
      const { db, control, events, rollback, release, physicalRelease, rows } = await setup(createDialect())
      const failure = new Error('release failed')
      release.mockImplementationOnce(async connection => {
        await physicalRelease(connection)
        throw failure
      })
      await expect(sql`INSERT INTO fixture VALUES (42)`.execute(db)).rejects.toBe(failure)
      expect(release).toHaveBeenCalledTimes(1)
      expect(rollback).not.toHaveBeenCalled()
      await control.flush?.()
      expect(events).toMatchObject([{ transaction_outcome: 'committed' }])
      expect(await rows()).toEqual([{ value: 42 }])
    })
  })
}
