import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/session";
import { isEncryptionConfigured } from "@/lib/crypto";
import { getBitrixStatus } from "@/modules/bitrix/integration";
import { BitrixCard } from "../BitrixCard";
import { IntegrationShell } from "../_components/IntegrationShell";

export const metadata: Metadata = { title: "Bitrix24 · Integrações" };

export default async function Bitrix24Page() {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const bitrix = await getBitrixStatus(tenantId);
  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      title="Bitrix24"
      hint="Envie os contatos e oportunidades do Fechai para o seu CRM Bitrix24."
    >
      <BitrixCard state={bitrix} available={isEncryptionConfigured()} />
    </IntegrationShell>
  );
}
