-- Optional, applied by the migration owner after provisioning gloss_support.
-- The runtime can submit aggregate counters but cannot access the support schema.
BEGIN;
CREATE SCHEMA IF NOT EXISTS gloss_ops;
REVOKE ALL ON SCHEMA gloss_ops FROM PUBLIC, gloss_runtime;
GRANT USAGE ON SCHEMA gloss_ops TO gloss_support;

CREATE TABLE IF NOT EXISTS gloss_ops.audit (
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL,
  ticket text NOT NULL,
  action text NOT NULL,
  target text NOT NULL,
  result text NOT NULL CHECK(result IN ('denied','started','finished','failed','limited'))
);
CREATE INDEX IF NOT EXISTS audit_actor ON gloss_ops.audit(actor,happened_at DESC);

CREATE OR REPLACE FUNCTION gloss_ops.record_event(staff text, incident text, operation text, resource text, outcome text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE allowed boolean := true;
BEGIN
  IF outcome='started' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(staff,952));
    IF (SELECT count(*) FROM gloss_ops.audit WHERE actor=staff AND result='started'
        AND happened_at>clock_timestamp()-interval '1 minute') >= 10 THEN
      outcome := 'limited';
      allowed := false;
    END IF;
  END IF;
  INSERT INTO gloss_ops.audit(actor,ticket,action,target,result)
    VALUES(staff,incident,operation,resource,outcome);
  RETURN allowed;
END $$;

-- Serialize with the normal session-issuance path. Never return identity or token fields.
CREATE OR REPLACE FUNCTION gloss_ops.devices(owner_id uuid, operation text, device_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE affected integer;
BEGIN
  PERFORM set_config('app.current_user_id',owner_id::text,true);
  IF operation='sessions' THEN
    RETURN (SELECT coalesce(jsonb_agg(d),'[]'::jsonb) FROM (
      SELECT id,kind,created_at,expires_at FROM public.sessions
      WHERE user_id=owner_id AND revoked_at IS NULL AND expires_at>now() AND kind<>'pair'
      ORDER BY created_at DESC,id DESC LIMIT 100
    ) d);
  END IF;
  IF operation='revoke-all' OR (operation='revoke' AND device_id IS NOT NULL) THEN
    PERFORM id FROM public.users WHERE id=owner_id FOR UPDATE;
    UPDATE public.sessions SET revoked_at=now()
      WHERE user_id=owner_id AND revoked_at IS NULL AND expires_at>now()
      AND (operation='revoke-all' OR id=device_id);
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN jsonb_build_object('revoked',affected);
  END IF;
  RAISE EXCEPTION 'Invalid session operation';
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA gloss_ops FROM PUBLIC, gloss_runtime;
GRANT EXECUTE ON FUNCTION gloss_ops.record_event(text,text,text,text,text), gloss_ops.devices(uuid,text,uuid) TO gloss_support;
REVOKE ALL ON ALL TABLES IN SCHEMA gloss_ops FROM PUBLIC, gloss_support, gloss_runtime;

-- One fixed-size ring across replicas. No account or request identifiers.
CREATE TABLE IF NOT EXISTS gloss_ops.minutes (
  slot smallint PRIMARY KEY CHECK(slot BETWEEN 0 AND 59),
  bucket timestamptz NOT NULL,
  requests bigint NOT NULL,
  failures bigint NOT NULL,
  slow bigint NOT NULL,
  elapsed_ms bigint NOT NULL,
  dropped bigint NOT NULL
);
REVOKE ALL ON gloss_ops.minutes FROM PUBLIC, gloss_runtime, gloss_support;
GRANT SELECT ON gloss_ops.minutes TO gloss_support;

CREATE OR REPLACE FUNCTION public.gloss_record_window(n integer, failed integer, delayed integer, avg_ms integer, lost integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE stamp timestamptz := date_trunc('minute',clock_timestamp());
BEGIN
  IF n<0 OR failed NOT BETWEEN 0 AND n OR delayed NOT BETWEEN 0 AND n OR avg_ms<0 OR lost<0 THEN
    RAISE EXCEPTION 'Invalid service window';
  END IF;
  INSERT INTO gloss_ops.minutes AS m(slot,bucket,requests,failures,slow,elapsed_ms,dropped)
    VALUES (extract(minute from stamp AT TIME ZONE 'UTC')::smallint, stamp,n,failed,delayed,n::bigint*avg_ms,lost)
  ON CONFLICT(slot) DO UPDATE SET
    bucket=excluded.bucket,
    requests=excluded.requests+CASE WHEN m.bucket=excluded.bucket THEN m.requests ELSE 0 END,
    failures=excluded.failures+CASE WHEN m.bucket=excluded.bucket THEN m.failures ELSE 0 END,
    slow=excluded.slow+CASE WHEN m.bucket=excluded.bucket THEN m.slow ELSE 0 END,
    elapsed_ms=excluded.elapsed_ms+CASE WHEN m.bucket=excluded.bucket THEN m.elapsed_ms ELSE 0 END,
    dropped=excluded.dropped+CASE WHEN m.bucket=excluded.bucket THEN m.dropped ELSE 0 END
  WHERE m.bucket<=excluded.bucket;
END $$;
REVOKE ALL ON FUNCTION public.gloss_record_window(integer,integer,integer,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gloss_record_window(integer,integer,integer,integer,integer) TO gloss_runtime;
COMMIT;
