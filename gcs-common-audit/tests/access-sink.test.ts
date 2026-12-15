import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import nodeProcess from 'node:process'
import { Pool } from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAccessSink } from '../pg'

const postgresUrl = nodeProcess.env.AUDIT_TEST_POSTGRES_URL

function event(): Parameters<ReturnType<typeof createAccessSink>['add']>[0] {
  return {
    response: { closed: true },
    record: {
      id: randomUUID(), occurred_at: new Date().toISOString(), source: 'admin', target: 'portal',
      actor_id: null, request_id: null, operation: 'SELECT', duration_ms: 1, row_count: 1,
      outcome: 'success', transaction_outcome: 'committed',
    },
  }
}

describe.skipIf(!postgresUrl)('PostgreSQL access sink', () => {
  const name = 'audit_sink_' + randomUUID().replaceAll('-', '')
  const owner = new Pool({ connectionString: postgresUrl })
  const url = new URL(postgresUrl || 'postgres://localhost')
  url.pathname = '/' + name
  const connectionString = url.href
  const database = new Pool({ connectionString })

  beforeAll(async () => {
    await owner.query('CREATE DATABASE ' + name)
    await database.query(await readFile(new URL('../access.sql', import.meta.url), 'utf8'))
  })

  afterEach(() => { vi.restoreAllMocks() })

  afterAll(async () => {
    await database.end()
    await owner.query('DROP DATABASE IF EXISTS ' + name)
    await owner.end()
  })

  it('drains all completed batches and warns only for unfinished work', async () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sink = createAccessSink(connectionString)
    sink.add({ ...event(), response: { closed: false } })
    sink.add({ ...event(), transaction: { attemptedCommit: false, released: false } })
    const completed = Array.from({ length: 336 }, event)
    for (const item of completed) sink.add(item)
    await sink.close()
    const stored = await database.query<{ id: string }>('SELECT id FROM audit.access_event')
    expect(stored.rows).toHaveLength(completed.length)
    expect(stored.rows.map(row => row.id).sort()).toEqual(completed.map(item => item.record.id).sort())
    expect(warning.mock.calls).toEqual([['Audit access events lost at shutdown', { count: 2 }]])
  })

  it('stops after one rejected batch and reports the remaining queue', async () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sink = createAccessSink(connectionString)
    const invalid = event()
    invalid.record.duration_ms = -1
    sink.add(invalid)
    for (let index = 0; index < 100; index++) sink.add(event())
    await sink.close()
    expect(warning.mock.calls).toEqual([
      ['Audit access batch could not be stored', { count: 100, code: '23514' }],
      ['Audit access events lost at shutdown', { count: 101 }],
    ])
  })

  it('persists sustained bursts above one batch per tick without overflow before shutdown', async () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const sink = createAccessSink(connectionString)
    const requestId = randomUUID()
    try {
      for (let burst = 0; burst < 3; burst++) {
        for (let index = 0; index < 1200; index++) {
          const item = event()
          item.record.request_id = requestId
          sink.add(item)
        }
        if (burst < 2) await new Promise(resolve => setTimeout(resolve, 1500))
      }
      await vi.waitFor(async () => {
        const stored = await database.query<{ total: number }>(
          'SELECT count(*)::int AS total FROM audit.access_event WHERE request_id = $1', [requestId],
        )
        expect(stored.rows[0]?.total).toBe(3600)
      }, { timeout: 3000, interval: 100 })
      expect(warning).not.toHaveBeenCalled()
    } finally {
      await sink.close()
    }
  }, 10000)
})
