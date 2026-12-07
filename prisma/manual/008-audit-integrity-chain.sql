-- SEG-09: aplica após o db push e sela somente as próximas inclusões.
-- A função e o gatilho são trocados na mesma transação para preservar a cobertura.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.audit_integrity_tenant_hash(tenant_id text)
RETURNS text
LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('fechai-audit-tenant-v1:' || tenant_id, 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.audit_integrity_row_hash(entry public."AuditLog")
RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
    'fechai-audit-row-v1',
    entry."integritySequence", entry."integrityPrevHash", entry."integrityTenantHash",
    entry.id, entry."tenantName", entry."actorId", entry."actorEmail", entry."actorRole", entry.impersonated,
    entry.event, entry.kind, entry."targetType", entry."targetId", entry."targetLabel",
    entry.before, entry.after, entry.meta, entry.ip, entry."userAgent", entry.revertible,
    entry."revertedAt", entry."revertedById", entry."revertedByEmail", entry."revertLogId",
    entry."revertsLogId", entry."createdAt"
  )::text, 'UTF8')), 'hex');
$$;

CREATE OR REPLACE FUNCTION public.audit_integrity_seal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  previous_sequence bigint;
  previous_hash text;
BEGIN
  -- Namespace distinto da trava de reversão. A sequência só avança com a transação.
  PERFORM pg_catalog.pg_advisory_xact_lock(19009008, 1);
  SELECT log."integritySequence", log."integrityHash"
    INTO previous_sequence, previous_hash
    FROM public."AuditLog" AS log
   WHERE log."integritySequence" IS NOT NULL
   ORDER BY log."integritySequence" DESC
   LIMIT 1;

  IF NOT FOUND THEN
    previous_sequence := 0;
    previous_hash := pg_catalog.repeat('0', 64);
  ELSIF previous_sequence <= 0 OR previous_hash IS NULL OR previous_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Selo inválido no último evento da auditoria' USING ERRCODE = '23514';
  END IF;

  NEW."integritySequence" := previous_sequence + 1;
  NEW."integrityPrevHash" := previous_hash;
  -- tenantId pode mudar para NULL ao excluir a conta. O selo conserva apenas o hash.
  NEW."integrityTenantHash" := public.audit_integrity_tenant_hash(NEW."tenantId");
  NEW."integrityHash" := public.audit_integrity_row_hash(NEW);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS audit_integrity_seal_insert ON public."AuditLog";
CREATE TRIGGER audit_integrity_seal_insert
  BEFORE INSERT ON public."AuditLog"
  FOR EACH ROW EXECUTE FUNCTION public.audit_integrity_seal();

-- A âncora externa é opcional. Se informada, valida o elo daquela sequência
-- mesmo quando o banco já recebeu eventos posteriores.
CREATE OR REPLACE FUNCTION public.verify_audit_integrity(
  expected_sequence bigint DEFAULT NULL,
  expected_hash text DEFAULT NULL
)
RETURNS TABLE (
  ok boolean, sealed_count bigint, legacy_count bigint,
  head_sequence bigint, head_hash text, invalid_count bigint
)
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH ordered AS (
    SELECT log."integritySequence" AS sequence, log."integrityHash" AS hash,
           log."integrityPrevHash" AS previous_hash,
           pg_catalog.lag(log."integritySequence", 1, 0::bigint) OVER chronology AS preceding_sequence,
           pg_catalog.lag(log."integrityHash", 1, pg_catalog.repeat('0', 64)) OVER chronology AS preceding_hash,
           log."integrityHash" IS DISTINCT FROM public.audit_integrity_row_hash(log)
             OR (log."integrityTenantHash" IS NOT NULL AND log."integrityTenantHash" !~ '^[0-9a-f]{64}$')
             OR (log."tenantId" IS NOT NULL AND log."integrityTenantHash"
                   IS DISTINCT FROM public.audit_integrity_tenant_hash(log."tenantId")) AS changed
      FROM public."AuditLog" AS log
     WHERE log."integritySequence" IS NOT NULL
    WINDOW chronology AS (ORDER BY log."integritySequence")
  ), seals AS (
    SELECT pg_catalog.count(*) AS sealed_count,
           pg_catalog.count(*) FILTER (WHERE changed OR sequence <= 0
             OR (sequence::numeric - 1) <> preceding_sequence
             OR previous_hash IS NULL OR previous_hash IS DISTINCT FROM preceding_hash) AS invalid_count
      FROM ordered
  ), unsealed AS (
    SELECT pg_catalog.count(*) FILTER (WHERE "integrityHash" IS NULL
             AND "integrityPrevHash" IS NULL AND "integrityTenantHash" IS NULL) AS legacy_count,
           pg_catalog.count(*) FILTER (WHERE "integrityHash" IS NOT NULL
             OR "integrityPrevHash" IS NOT NULL OR "integrityTenantHash" IS NOT NULL) AS invalid_count
      FROM public."AuditLog"
     WHERE "integritySequence" IS NULL
  ), head AS (
    SELECT log."integritySequence" AS sequence, log."integrityHash" AS hash
      FROM public."AuditLog" AS log
     WHERE log."integritySequence" IS NOT NULL
     ORDER BY log."integritySequence" DESC
     LIMIT 1
  ), status AS (
    SELECT seals.sealed_count, unsealed.legacy_count, head.sequence, head.hash,
           seals.invalid_count + unsealed.invalid_count
             + CASE
                 WHEN expected_sequence IS NULL AND expected_hash IS NULL THEN 0
                 WHEN expected_sequence > 0 AND expected_hash ~ '^[0-9a-f]{64}$' AND EXISTS (
                   SELECT 1 FROM public."AuditLog" AS log
                    WHERE log."integritySequence" = expected_sequence AND log."integrityHash" = expected_hash
                 ) THEN 0
                 ELSE 1
               END
             + (3 - (
                 SELECT pg_catalog.count(*) FROM pg_catalog.pg_trigger AS trigger_info
                  WHERE trigger_info.tgrelid = 'public."AuditLog"'::pg_catalog.regclass
                    AND trigger_info.tgenabled IN ('O', 'A')
                    AND (
                      (trigger_info.tgname = 'audit_integrity_seal_insert'
                        AND trigger_info.tgfoid = pg_catalog.to_regprocedure('public.audit_integrity_seal()')
                        AND trigger_info.tgtype = 7) -- linha, BEFORE, INSERT
                      OR (trigger_info.tgfoid = pg_catalog.to_regprocedure('public.audit_log_require_append_only()') AND (
                        (trigger_info.tgname = 'audit_log_append_only_rows' AND trigger_info.tgtype = 27) -- linha, BEFORE, UPDATE/DELETE
                        OR (trigger_info.tgname = 'audit_log_append_only_truncate' AND trigger_info.tgtype = 34) -- instrução, BEFORE, TRUNCATE
                      ))
                    )
               )) AS invalid_count
      FROM seals CROSS JOIN unsealed LEFT JOIN head ON true
  )
  SELECT status.invalid_count = 0, status.sealed_count, status.legacy_count,
         status.sequence, status.hash, status.invalid_count
    FROM status;
$$;

COMMIT;
