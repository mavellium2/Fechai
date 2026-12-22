import type { Metadata } from "next";
import { BitrixCard } from "./BitrixCard";
import { getBitrixStatus } from "@/modules/bitrix/integration";
import { requireSession, requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { pendingEmailOwner } from "@/modules/auth/email-verification";
import { EmailConfirmationNotice } from "@/components/auth/EmailConfirmationNotice";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { ensureTenantWidgetDeployed } from "@/lib/widget/deploy";
import { isEncryptionConfigured } from "@/lib/crypto";
import { WhatsappHistoryRecovery } from "./WhatsappHistoryRecovery";
import { readHistoryRecovery } from "@/modules/inbound/history-recovery";
import { listUnits, unitsOfMember } from "@/modules/units/units";
import { CalendarsTab, loadCalendarsTab } from "./CalendarsTab";
import { OtherChannels } from "./OtherChannels";
import { WhatsappChannels, whatsappChannelsState } from "./WhatsappChannels";

export const metadata: Metadata = { title: "Integrações" };

/** As famílias de integração da tela. `canais` é o padrão. */
const TABS = [
  { key: "canais", label: "Canais" },
  { key: "calendarios", label: "Calendários" },
  { key: "crm", label: "CRM" },
] as const;

export default async function IntegracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string; unidade?: string }>;
}) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const unconfirmed = member.impersonating ? null : await pendingEmailOwner(tenantId);
  const actualSession = await requireSession();
  const { aba, unidade } = await searchParams;
  // Parâmetro de URL é editável: qualquer coisa fora da lista cai em "canais".
  const tab = TABS.some((t) => t.key === aba) ? (aba as (typeof TABS)[number]["key"]) : "canais";

  const since = new Date(new Date().getTime() - 7 * 86_400_000);
  const [allInstances, inboundLast7, tenant, agent, units] = await Promise.all([
    prisma.whatsappInstance.findMany({ where: { tenantId } }),
    prisma.message.count({
      where: { role: "user", createdAt: { gte: since }, conversation: { tenantId } },
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        widgetColor: true,
        widgetGreeting: true,
        widgetIconType: true,
        widgetIconEmoji: true,
        widgetIconUrl: true,
        widgetShape: true,
        widgetBorderColor: true,
        widgetEnabled: true,
        whatsappIgnoreGroups: true,
        metaWhatsappEnabled: true,
        evolutionWhatsappEnabled: true,
      },
    }),
    prisma.agent.findFirst({
      where: { tenantId, archived: false },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { name: true, enabled: true },
    }),
    // SEG-07: cada unidade tem os próprios números. A principal vem primeiro.
    listUnits(tenantId),
  ]);
  const unit = units.find((u) => u.id === unidade) ?? units[0];
  // Linha sem unidade (de antes das unidades) é da principal.
  const instances = allInstances.filter((i) => (i.unitId ?? units[0]?.id) === unit?.id);
  const unitId = unit?.id;
  const unitHref = (id: string) => (id === units[0]?.id ? "/integracoes" : `/integracoes?unidade=${id}`);

  // Publica o widget.js do tenant na CDN na primeira visita — sem comando
  // manual. No-op se já foi publicado (ver ensureTenantWidgetDeployed).
  await ensureTenantWidgetDeployed(tenantId);

  // Só a aba de calendários precisa disso: nada de pagar por essas queries em
  // quem abriu a tela para conectar o WhatsApp.
  const calendars = tab === "calendarios" 
    ? await loadCalendarsTab(tenantId, !(await unitsOfMember(tenantId, member.userId, member.teamRole))) : null;

  const bitrix = tab === "crm" ? await getBitrixStatus(tenantId) : null;

  const channels = whatsappChannelsState(instances, tenant);
  const { connected, evolutionEnabled, evolutionConfigured, evolutionRow } = channels;

  return (
    <div className="w-full space-y-8">
      <PageHeader
        eyebrow="integracoes"
        title="Integrações"
        hint={
          connected
            ? "Seu agente já responde no WhatsApp. Aqui você acompanha a conexão e liga os outros canais."
            : "Ligue os canais onde seu agente atende — o WhatsApp e o botão no seu site."
        }
      />

      {unconfirmed && <EmailConfirmationNotice email={unconfirmed.email} />}

      <FilterTabs
        options={TABS.map((t) => ({ key: t.key, label: t.label }))}
        active={tab}
        href={(key) => (key === "canais" ? "/integracoes" : `/integracoes?aba=${key}`)}
        label="Tipo de integração"
      />

      {calendars && <CalendarsTab {...calendars} />}

      {tab === "crm" && <BitrixCard state={bitrix} available={isEncryptionConfigured()} />}

      {tab === "canais" && (
        <>
      {units.length > 1 && unit && (
        // SEG-07: cada unidade conecta os próprios números. Quem tem uma só
        // unidade não vê esta escolha.
        <FilterTabs
          options={units.map((u) => ({ key: u.id, label: u.name }))}
          active={unit.id}
          href={unitHref}
          label="Unidade"
        />
      )}
      {actualSession.user.role === "SUPERADMIN" && evolutionEnabled && evolutionRow?.externalId && (
        <WhatsappHistoryRecovery initial={await readHistoryRecovery(tenantId)} />
      )}
      {evolutionEnabled && !evolutionConfigured && (
        <Alert tone="warn" title="Conexão indisponível neste ambiente">
          A Evolution API não está configurada neste ambiente.{" "}
          <ButtonLink href="/conversas" variant="ghost" size="sm" className="ml-1 underline">
            Ir para Conversas
          </ButtonLink>
        </Alert>
      )}

      <WhatsappChannels
        state={channels}
        tenantId={tenantId}
        unitId={unitId}
        inboundLast7={inboundLast7}
        agentName={agent?.name ?? "Agente"}
        agentEnabled={agent?.enabled ?? false}
        ignoreGroups={tenant?.whatsappIgnoreGroups ?? true}
      />

      <OtherChannels tenantId={tenantId} tenant={tenant} />
        </>
      )}
    </div>
  );
}
