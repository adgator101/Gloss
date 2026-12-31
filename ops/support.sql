-- Optional, applied by the migration owner after provisioning gloss_support.
-- No changes to the permissions of the public application.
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
COMMIT;
