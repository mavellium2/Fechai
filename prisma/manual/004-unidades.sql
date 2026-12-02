-- Unidades (SEG-07): a conexão de WhatsApp passa a ser única por provedor POR
-- UNIDADE, e não mais por conta. O índice único é novo numa tabela com linhas,
-- e o db push recusaria criá-lo sem --accept-data-loss. Linhas de antes das
-- unidades ficam com "unitId" nulo, e nulos não colidem num índice único do
-- Postgres; por isso é seguro criar aqui, antes do db push. A coluna nasce
-- aqui também, para o índice existir; o db push conclui a chave estrangeira e
-- remove o índice antigo (tenantId, provider), o que não perde dado.
DO $$
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF to_regclass('"WhatsappInstance"') IS NOT NULL THEN
    ALTER TABLE "WhatsappInstance" ADD COLUMN IF NOT EXISTS "unitId" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "WhatsappInstance_tenantId_provider_unitId_key"
      ON "WhatsappInstance" ("tenantId", "provider", "unitId");
  END IF;
END;
$$;
