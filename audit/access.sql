CREATE SCHEMA audit;
REVOKE ALL ON SCHEMA audit FROM PUBLIC;

CREATE TABLE audit.access_event (
  id uuid PRIMARY KEY,
  occurred_at timestamptz(3) NOT NULL,
  source text NOT NULL CHECK (source IN ('admin', 'portal')),
  target text NOT NULL CHECK (target IN ('admin', 'portal')),
  actor_id text,
  request_id uuid,
  operation text NOT NULL CHECK (operation IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'WITH', 'OTHER')),
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  row_count integer,
  outcome text NOT NULL CHECK (outcome IN ('success', 'failed')),
  transaction_outcome text NOT NULL CHECK (transaction_outcome IN ('committed', 'rolled_back', 'unknown'))
);

CREATE INDEX access_event_history ON audit.access_event (source, occurred_at DESC, id DESC);
CREATE INDEX access_event_request ON audit.access_event (request_id);

CREATE INDEX access_event_expiry ON audit.access_event (occurred_at, id);

CREATE FUNCTION audit.expire_events(retention_days integer DEFAULT 30)
RETURNS bigint LANGUAGE sql SET search_path = pg_catalog AS $$
  WITH expired AS (
    SELECT id FROM audit.access_event
    WHERE retention_days > 0 AND occurred_at < statement_timestamp() - make_interval(days => retention_days)
    ORDER BY occurred_at, id LIMIT 1000 FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM audit.access_event AS event USING expired
    WHERE event.id = expired.id RETURNING 1
  )
  SELECT count(*) FROM removed
$$;

REVOKE ALL ON FUNCTION audit.expire_events(integer) FROM PUBLIC;
