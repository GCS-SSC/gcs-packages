ALTER TABLE audit.change_event ALTER COLUMN request_id TYPE text;

CREATE OR REPLACE FUNCTION audit.capture_change() RETURNS trigger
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
     nullif(current_setting('app.audit_request_id', true), ''),
     prior_scope, next_scope,
     prior_key, next_key, prior_values, next_values);
  RETURN NULL;
END
$$;
