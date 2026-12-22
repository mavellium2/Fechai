-- SEG-09: prepara o vínculo único antes do db push, mesmo com histórico.
-- Entradas existentes ficam com NULL. O db push cria a chave estrangeira.
DO $$
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF to_regclass('"AuditLog"') IS NOT NULL THEN
    ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "revertsLogId" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "AuditLog_revertsLogId_key"
      ON "AuditLog" ("revertsLogId");
  END IF;
END;
$$;
