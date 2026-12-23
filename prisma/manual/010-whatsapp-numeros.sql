-- Vários números de WhatsApp por QR code na mesma unidade.
-- A conexão passa a ser única por (conta, provedor, unidade, posição), e não mais
-- por (conta, provedor, unidade). Toda linha existente nasce na posição 0, então o
-- novo índice não colide com nada e é seguro criá-lo antes do `prisma db push`,
-- que conclui o resto e remove o índice antigo (não perde dado).
DO $$
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF to_regclass('"WhatsappInstance"') IS NOT NULL THEN
    ALTER TABLE "WhatsappInstance" ADD COLUMN IF NOT EXISTS "slot" INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE "WhatsappInstance" ADD COLUMN IF NOT EXISTS "label" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "WhatsappInstance_tenantId_provider_unitId_slot_key"
      ON "WhatsappInstance" ("tenantId", "provider", "unitId", "slot");
  END IF;
END;
$$;
