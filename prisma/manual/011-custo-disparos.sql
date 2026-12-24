-- Custo dos disparos: tabela de preços da Meta e colunas de cobrança/custo.
-- O índice único de MessagePrice nasce aqui, antes do `prisma db push`, que
-- conclui o resto. Tudo é aditivo: nenhuma linha existente é alterada.
DO $$
BEGIN
  SET LOCAL lock_timeout = '5s';
  CREATE TABLE IF NOT EXISTS "MessagePrice" (
    "id" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priceMicros" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessagePrice_pkey" PRIMARY KEY ("id")
  );
  CREATE UNIQUE INDEX IF NOT EXISTS "MessagePrice_country_category_validFrom_key"
    ON "MessagePrice" ("country", "category", "validFrom");
  IF to_regclass('"BroadcastReceipt"') IS NOT NULL THEN
    ALTER TABLE "BroadcastReceipt" ADD COLUMN IF NOT EXISTS "pricingCategory" TEXT;
    ALTER TABLE "BroadcastReceipt" ADD COLUMN IF NOT EXISTS "pricingType" TEXT;
  END IF;
  IF to_regclass('"BroadcastRecipient"') IS NOT NULL THEN
    ALTER TABLE "BroadcastRecipient" ADD COLUMN IF NOT EXISTS "pricingCategory" TEXT;
    ALTER TABLE "BroadcastRecipient" ADD COLUMN IF NOT EXISTS "pricingType" TEXT;
    ALTER TABLE "BroadcastRecipient" ADD COLUMN IF NOT EXISTS "costMicros" INTEGER;
    ALTER TABLE "BroadcastRecipient" ADD COLUMN IF NOT EXISTS "costedAt" TIMESTAMP(3);
  END IF;
END;
$$;
