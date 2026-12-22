-- SEG-09: ative depois do db push e da troca para o aplicativo que grava
-- reversões em novas linhas. O dono da tabela administra a proteção.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.audit_log_require_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $guard$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A FK do tenant preserva o histórico ao excluir uma conta. O UPDATE
    -- interno só pode zerar tenantId, depois que o tenant foi removido.
    IF pg_catalog.pg_trigger_depth() > 1
       AND OLD."tenantId" IS NOT NULL
       AND NEW."tenantId" IS NULL
       AND (pg_catalog.to_jsonb(OLD) - 'tenantId') = (pg_catalog.to_jsonb(NEW) - 'tenantId')
       AND NOT EXISTS (
         SELECT 1 FROM public."Tenant" WHERE "id" = OLD."tenantId"
       ) THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = 'AuditLog preserva os eventos gravados e aceita apenas novas entradas.';
END;
$guard$;

DROP TRIGGER IF EXISTS audit_log_append_only_rows ON public."AuditLog";
CREATE TRIGGER audit_log_append_only_rows
BEFORE UPDATE OR DELETE ON public."AuditLog"
FOR EACH ROW EXECUTE FUNCTION public.audit_log_require_append_only();

DROP TRIGGER IF EXISTS audit_log_append_only_truncate ON public."AuditLog";
CREATE TRIGGER audit_log_append_only_truncate
BEFORE TRUNCATE ON public."AuditLog"
FOR EACH STATEMENT EXECUTE FUNCTION public.audit_log_require_append_only();

COMMIT;
