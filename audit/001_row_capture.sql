CREATE SCHEMA audit;
REVOKE ALL ON SCHEMA audit FROM PUBLIC;

CREATE TABLE audit.change_event (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  relation text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
  database_actor text NOT NULL,
  actor_id text,
  request_id uuid,
  before_scope text,
  after_scope text,
  before_key jsonb,
  after_key jsonb,
  before_values jsonb,
  after_values jsonb
);

CREATE INDEX change_event_before_scope ON audit.change_event (before_scope, occurred_at DESC, id DESC);
CREATE INDEX change_event_after_scope ON audit.change_event (after_scope, occurred_at DESC, id DESC);

CREATE FUNCTION audit.pick(row_data jsonb, names text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_object_agg(key, CASE WHEN jsonb_typeof(value) = 'number' THEN to_jsonb(value #>> '{}') ELSE value END), '{}'::jsonb)
  FROM jsonb_each(row_data)
  WHERE key = ANY(names)
$$;

CREATE FUNCTION audit.capture_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  prior jsonb;
  next jsonb;
  prior_key jsonb;
  next_key jsonb;
  prior_values jsonb;
  next_values jsonb;
  changed_fields text[];
  prior_scope text;
  next_scope text;
BEGIN
  IF TG_OP <> 'INSERT' THEN prior := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN next := to_jsonb(NEW); END IF;
  IF TG_OP = 'UPDATE' AND prior = next THEN RETURN NULL; END IF;

  prior_key := audit.pick(prior, string_to_array(TG_ARGV[1], ','));
  next_key := audit.pick(next, string_to_array(TG_ARGV[1], ','));
  changed_fields := string_to_array(TG_ARGV[2], ',');
  IF TG_OP = 'UPDATE' THEN
    changed_fields := ARRAY(
      SELECT field FROM unnest(changed_fields) AS tracked(field)
      WHERE prior -> field IS DISTINCT FROM next -> field
    );
  END IF;
  prior_values := audit.pick(prior, changed_fields);
  next_values := audit.pick(next, changed_fields);
  IF TG_ARGV[3] <> '' THEN
    IF prior IS NOT NULL THEN
      EXECUTE format('SELECT %s($1)', TG_ARGV[3]::regproc) INTO prior_scope USING prior;
    END IF;
    IF next IS NOT NULL THEN
      EXECUTE format('SELECT %s($1)', TG_ARGV[3]::regproc) INTO next_scope USING next;
    END IF;
  ELSE
    prior_scope := prior ->> TG_ARGV[0];
    next_scope := next ->> TG_ARGV[0];
  END IF;

  INSERT INTO audit.change_event
    (relation, operation, database_actor, actor_id, request_id, before_scope, after_scope,
     before_key, after_key, before_values, after_values)
  VALUES
    (TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, TG_OP, session_user,
     nullif(current_setting('app.audit_actor_id', true), ''),
     nullif(current_setting('app.audit_request_id', true), '')::uuid,
     prior_scope, next_scope,
     prior_key, next_key, prior_values, next_values);
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION audit.capture_change() FROM PUBLIC;

CREATE FUNCTION audit.track_table(target regclass, audience text, keys text[], fields text[], resolver regprocedure DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF (audience IS NOT NULL AND resolver IS NOT NULL)
    OR (resolver IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_proc WHERE oid = resolver AND pronargs = 1
        AND proargtypes[0] = 'jsonb'::regtype AND prorettype = 'text'::regtype AND NOT proretset
    ))
    OR cardinality(keys) = 0 OR EXISTS (
    SELECT 1
    FROM unnest(keys || fields || CASE WHEN audience IS NULL THEN ARRAY[]::text[] ELSE ARRAY[audience] END) AS selected(name)
    WHERE name IS NULL OR name LIKE '%,%' OR NOT EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = target AND attname = selected.name AND attnum > 0 AND NOT attisdropped
    )
  ) THEN
    RAISE EXCEPTION 'Invalid audit policy for %', target;
  END IF;
  EXECUTE format(
    'CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION audit.capture_change(%L, %L, %L, %L)',
    target, coalesce(audience, ''), array_to_string(keys, ','), array_to_string(fields, ','), coalesce(resolver::oid::regproc::text, '')
  );
END
$$;

REVOKE ALL ON FUNCTION audit.track_table(regclass, text, text[], text[], regprocedure) FROM PUBLIC;

CREATE INDEX change_event_history ON audit.change_event (occurred_at DESC, id DESC);
CREATE INDEX change_event_expiry ON audit.change_event (occurred_at, id);
CREATE INDEX change_event_request ON audit.change_event (request_id);

CREATE FUNCTION audit.expire_events(retention_days integer DEFAULT 365)
RETURNS bigint LANGUAGE sql SET search_path = pg_catalog AS $$
  WITH expired AS (
    SELECT id FROM audit.change_event
    WHERE retention_days > 0 AND occurred_at < statement_timestamp() - make_interval(days => retention_days)
    ORDER BY occurred_at, id LIMIT 1000 FOR UPDATE SKIP LOCKED
  ), removed AS (
    DELETE FROM audit.change_event AS event USING expired
    WHERE event.id = expired.id RETURNING 1
  )
  SELECT count(*) FROM removed
$$;

REVOKE ALL ON FUNCTION audit.expire_events(integer) FROM PUBLIC;
