-- SEG-09: prepara as colunas do selo e o índice único antes do db push.
-- As entradas anteriores à ativação permanecem com os quatro campos nulos.
DO $$
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF pg_catalog.to_regclass('public."AuditLog"') IS NOT NULL THEN
    ALTER TABLE public."AuditLog"
      ADD COLUMN IF NOT EXISTS "integritySequence" BIGINT,
      ADD COLUMN IF NOT EXISTS "integrityHash" TEXT,
      ADD COLUMN IF NOT EXISTS "integrityPrevHash" TEXT,
      ADD COLUMN IF NOT EXISTS "integrityTenantHash" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "AuditLog_integritySequence_key"
      ON public."AuditLog" ("integritySequence");
  END IF;
END;
$$;
