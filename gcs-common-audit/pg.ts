import { randomUUID } from 'node:crypto'
import { Client, Pool } from 'pg'
import type { PoolConfig } from 'pg'

type App = 'admin' | 'portal'
type Outcome = 'committed' | 'rolled_back' | 'unknown'
type Request = { response: { closed: boolean }; id: string; actorId?: string }
type Access = {
  id: string
  occurred_at: string
  source: App
  target: App
  actor_id: string | null
  request_id: string | null
  operation: string
  duration_ms: number
  row_count: number | null
  outcome: 'success' | 'failed'
  transaction_outcome: Outcome
}
type Transaction = { settled?: Outcome; attemptedCommit: boolean; released: boolean }
type Pending = { record: Access; response?: Request['response']; transaction?: Transaction }

export function createAccessSink(connectionString: string) {
  const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000, statement_timeout: 5000 })
  pool.on('error', () => console.error('Audit access store idle connection failed'))
  const pending: Pending[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let flushing: Promise<void> | undefined
  let closed = false
  let dropped = 0
  let delay = 1000

  async function flushBatch(remaining: number) {
    if (dropped) {
      console.error('Audit access events dropped', { count: dropped })
      dropped = 0
    }
    const batch = pending.filter(item => (!item.response || item.response.closed)
      && (!item.transaction || item.transaction.released)).slice(0, Math.min(100, remaining))
    if (!batch.length) return 0
    try {
      await pool.query(
        'INSERT INTO audit.access_event SELECT * FROM jsonb_populate_recordset(NULL::audit.access_event, $1) ON CONFLICT DO NOTHING',
        [JSON.stringify(batch.map(({ record, transaction }) => ({
          ...record, transaction_outcome: transaction?.settled ?? record.transaction_outcome,
        })))],
      )
      delay = 1000
      const delivered = new Set(batch)
      for (let i = pending.length - 1; i >= 0; i--) {
        const item = pending[i]
        if (item && delivered.has(item)) pending.splice(i, 1)
      }
      return batch.length
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        && /^[A-Z0-9_]{1,24}$/.test(error.code) ? error.code : 'UNKNOWN'
      delay = Math.min(delay * 2, 60000)
      console.error('Audit access batch could not be stored', { count: batch.length, code })
      return 0
    }
  }

  async function drain() {
    let remaining = pending.length
    do {
      const delivered = await flushBatch(remaining)
      if (!delivered) break
      remaining -= delivered
    } while (remaining > 0)
  }

  function schedule() {
    if (closed || timer || flushing) return
    timer = setTimeout(() => {
      timer = undefined
      flushing = drain().finally(() => {
        flushing = undefined
        if (pending.length || dropped) schedule()
      })
    }, delay)
    timer.unref()
  }

  return {
    add(item: Pending) {
      if (closed || pending.length >= 2000) dropped += 1
      else pending.push(item)
      schedule()
    },
    async close() {
      closed = true
      clearTimeout(timer)
      await flushing
      await drain()
      if (pending.length) console.error('Audit access events lost at shutdown', { count: pending.length })
      await pool.end()
    },
  }
}

function queryText(input: unknown): string {
  if (typeof input === 'string') return input
  if (input && typeof input === 'object' && 'text' in input && typeof input.text === 'string') return input.text
  return ''
}

function affectedRows(result: unknown) {
  return result && typeof result === 'object' && 'rowCount' in result
    && typeof result.rowCount === 'number' && Number.isInteger(result.rowCount)
    && result.rowCount >= 0 && result.rowCount <= 2147483647 ? result.rowCount : null
}

export function createAuditedPool(
  config: PoolConfig,
  options: { source: App; target: App; request: () => Request | undefined; sink?: ReturnType<typeof createAccessSink> },
) {
  const sink = options.sink
  if (!sink) return new Pool(config)
  const transactions = new WeakMap<object, Transaction>()

  class AuditedClient extends Client {
    override query = new Proxy(Client.prototype.query, {
      apply: (query, client: object, args: unknown[]) => {
        const text = queryText(args[0])
        const verb = /^[\s]*(\w+)/.exec(text)?.[1]?.toUpperCase()
        const transaction = transactions.get(client)
        const request = options.request()
        const actorId = request?.actorId ?? null
        const time = performance.now()
        const operation = verb && ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'WITH'].includes(verb) ? verb : 'OTHER'
        const begin = verb === 'BEGIN' || (verb === 'START' && /^\s*START\s+TRANSACTION\b/i.test(text))
        const control = begin || verb === 'COMMIT' || verb === 'ROLLBACK'
        if (transaction && verb === 'COMMIT') transaction.attemptedCommit = true

        function finish(result: unknown, failed: boolean) {
          if (control) {
            if (begin && !failed) transactions.set(client, { attemptedCommit: false, released: false })
            if (transaction && verb === 'COMMIT') {
              const command = !failed && result && typeof result === 'object' && 'command' in result ? result.command : null
              transaction.settled = command === 'COMMIT' ? 'committed' : command === 'ROLLBACK' ? 'rolled_back' : 'unknown'
            }
            if (transaction && verb === 'ROLLBACK' && /^\s*ROLLBACK\s*;?\s*$/i.test(text) && !failed
              && !transaction.attemptedCommit) transaction.settled = 'rolled_back'
            return
          }
          if (!text || text.includes("set_config('app.audit_actor_id'") || text.includes("current_setting('app.audit_actor_id'")) return
          sink?.add({
            record: {
              id: randomUUID(), occurred_at: new Date().toISOString(), source: options.source, target: options.target,
              actor_id: actorId, request_id: request?.id ?? null, operation,
              duration_ms: Math.round(performance.now() - time), row_count: affectedRows(result),
              outcome: failed ? 'failed' : 'success', transaction_outcome: failed ? 'unknown' : 'committed',
            },
            response: request?.response,
            transaction,
          })
        }

        const callback = args.at(-1)
        if (typeof callback === 'function') {
          args[args.length - 1] = (error: unknown, result: unknown) => {
            finish(result, Boolean(error))
            return Reflect.apply(callback, undefined, [error, result])
          }
        }
        let result: unknown
        try {
          result = Reflect.apply(query, client, args)
        } catch (error) {
          finish(undefined, true)
          throw error
        }
        if (result instanceof Promise) {
          return result.then(value => {
            finish(value, false)
            return value
          }, (error: unknown) => {
            finish(undefined, true)
            throw error
          })
        }
        return result
      },
    })
  }

  const pool = new Pool({ ...config, Client: AuditedClient })
  pool.on('release', (_error, client) => {
    const transaction = transactions.get(client)
    if (transaction) {
      transaction.settled ??= 'unknown'
      transaction.released = true
      transactions.delete(client)
    }
  })
  return pool
}
