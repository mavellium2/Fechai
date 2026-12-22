import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { AtSign, Building2, CalendarDays, Globe, MessageCircle, ShieldCheck, Smartphone, Stethoscope } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { pendingEmailOwner } from "@/modules/auth/email-verification";
import { EmailConfirmationNotice } from "@/components/auth/EmailConfirmationNotice";
import { Alert } from "@/components/ui/alert";
import { PageHeader } from "@/components/ui/page-header";
import { ensureTenantWidgetDeployed } from "@/lib/widget/deploy";
import { isEncryptionConfigured } from "@/lib/crypto";
import { getBitrixStatus } from "@/modules/bitrix/integration";
import { isGoogleCalendarConfigured } from "@/modules/scheduling/google";
import { getCalendarFeatures } from "@/modules/scheduling/features";
import { getClinicorpStatus } from "@/modules/scheduling/clinicorp";
import { getIcloudStatus } from "@/modules/scheduling/icloud";
import { instagramAppConfig } from "@/modules/instagram/config";
import { getInstagramStatus } from "@/modules/instagram/connection";
import { listUnits } from "@/modules/units/units";
import { buildOverview, daysUntil } from "@/modules/integrations/overview";
import { INTEGRATION_ROUTES, legacyRedirect } from "@/modules/integrations/routes";
import type { CardStatus } from "@/modules/integrations/overview";
import { IntegrationsDirectory, type DirectoryItem } from "./IntegrationsDirectory";

export const metadata: Metadata = { title: "Integrações" };

const ICON = "text-white/60";

/**
 * Visão geral: só o catálogo. Cada integração se configura na própria sub-rota
 * (ver `INTEGRATION_ROUTES`). O cálculo aqui é leve — nada de chamada de rede.
 */
export default async function IntegracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ aba?: string; unidade?: string }>;
}) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  // Links antigos (`?aba=` e `?unidade=`) seguem funcionando.
  const legacy = legacyRedirect(await searchParams);
  if (legacy) redirect(legacy);

  const unconfirmed = member.impersonating ? null : await pendingEmailOwner(tenantId);

  const [instances, tenant, units, features, googleRow, clinicorpRow, icloudRow, bitrix, igStatus] = await Promise.all([
    prisma.whatsappInstance.findMany({ where: { tenantId } }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { widgetEnabled: true, metaWhatsappEnabled: true, evolutionWhatsappEnabled: true },
    }),
    listUnits(tenantId),
    getCalendarFeatures(tenantId),
    prisma.calendarIntegration.findUnique({ where: { tenantId } }),
    getClinicorpStatus(tenantId),
    getIcloudStatus(tenantId),
    getBitrixStatus(tenantId),
    // Só o banco, sem rede. Sem unidade = a principal.
    getInstagramStatus(tenantId).then((r) => r.connection),
  ]);

  // Publica o widget.js do tenant na CDN na primeira visita — sem comando
  // manual. No-op se já foi publicado (ver ensureTenantWidgetDeployed).
  await ensureTenantWidgetDeployed(tenantId);

  // A visão geral olha a unidade principal; as demais se veem em /integracoes/whatsapp?unidade=.
  // Linha sem unidade (de antes das unidades) é da principal.
  const mainUnitId = units[0]?.id;
  const mainInstances = instances.filter((i) => (i.unitId ?? mainUnitId) === mainUnitId);
  const metaEnabled = tenant?.metaWhatsappEnabled ?? false;
  const evolutionRow = mainInstances.find((i) => i.provider !== "meta") ?? null;
  // Falha fechada: sem liberação do admin, a linha da Meta não é considerada.
  const metaRow = metaEnabled ? (mainInstances.find((i) => i.provider === "meta") ?? null) : null;
  const encryption = isEncryptionConfigured();

  const { cards, alerts } = buildOverview({
    evolutionEnabled: tenant?.evolutionWhatsappEnabled ?? true,
    metaEnabled,
    evolutionRow: evolutionRow ? { status: evolutionRow.status, externalId: evolutionRow.externalId } : null,
    metaRow: metaRow ? { status: metaRow.status } : null,
    widgetEnabled: tenant?.widgetEnabled ?? false,
    google: {
      featureEnabled: features.googleEnabled,
      serverConfigured: isGoogleCalendarConfigured(),
      connected: Boolean(googleRow),
    },
    apple: {
      featureEnabled: features.icloudEnabled,
      serverConfigured: encryption,
      connected: Boolean(icloudRow),
      hasError: Boolean(icloudRow?.lastError || icloudRow?.authFailedAt || icloudRow?.connectionError),
    },
    clinicorp: {
      featureEnabled: features.clinicorpEnabled,
      serverConfigured: encryption,
      connected: Boolean(clinicorpRow),
      hasError: Boolean(clinicorpRow?.lastError),
    },
    instagram: {
      serverConfigured: instagramAppConfig() !== null,
      status: igStatus?.status === "connected" || igStatus?.status === "error" ? igStatus.status : igStatus ? "disconnected" : null,
      expiresInDays: daysUntil(igStatus?.tokenExpiresAt ?? null),
    },
    bitrix: bitrix
      ? { connected: bitrix.connected, enabled: bitrix.enabled, errors: bitrix.errors, uncertain: bitrix.uncertain }
      : null,
  });

  const item = (
    id: string, name: string, description: string, category: DirectoryItem["category"],
    href: string, icon: React.ReactNode, status: CardStatus,
  ): DirectoryItem => ({
    id, name, description, category, href, icon, state: status.state,
    detail: status.detail, actionable: status.actionable,
  });
  const items: DirectoryItem[] = [
    item("qr", "WhatsApp por QR code", "Conecte o número lendo um código no celular.", "Mensagens", INTEGRATION_ROUTES.whatsapp, <MessageCircle size={20} className="text-success" />, cards.qr),
    ...(metaEnabled ? [item("meta", "WhatsApp API oficial da Meta", "Número oficial para conversas e Disparos.", "Mensagens", INTEGRATION_ROUTES.whatsapp, <ShieldCheck size={20} className="text-iris" />, cards.meta)] : []),
    item("widget", "Botão no site", "Um código para colar no site e atender nele.", "Mensagens", INTEGRATION_ROUTES.widget, <Globe size={20} className="text-iris" />, cards.widget),
    item("instagram", "Instagram Direct", "Responder mensagens do Direct com o mesmo agente.", "Mensagens", INTEGRATION_ROUTES.instagram, <AtSign size={20} className={ICON} />, cards.instagram),
    item("google", "Google Agenda", "Espelha os horários marcados na agenda do Google.", "Agenda", INTEGRATION_ROUTES.googleAgenda, <CalendarDays size={20} className={ICON} />, cards.google),
    item("apple", "Calendário da Apple", "Envia horários ao iPhone e lê o que já está ocupado.", "Agenda", INTEGRATION_ROUTES.apple, <Smartphone size={20} className={ICON} />, cards.apple),
    item("clinicorp", "Clinicorp", "Envia horários à sua agenda e consulta os ocupados.", "Agenda", INTEGRATION_ROUTES.clinicorp, <Stethoscope size={20} className={ICON} />, cards.clinicorp),
    item("bitrix24", "Bitrix24", "Envia leads e agendamentos ao CRM do seu portal.", "Sistemas", INTEGRATION_ROUTES.bitrix24, <Building2 size={20} className={ICON} />, cards.bitrix24),
  ];

  return (
    <div className="w-full space-y-8">
      <PageHeader
        eyebrow="integracoes"
        title="Integrações"
        hint="Conecte os canais onde seu agente atende e os sistemas que ele usa."
      />

      {unconfirmed && <EmailConfirmationNotice email={unconfirmed.email} />}

      {alerts.length > 0 && (
        <Alert tone="warn" title={alerts.length === 1 ? "Uma integração precisa de atenção" : "Integrações que precisam de atenção"}>
          <ul className="space-y-1">
            {alerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3">
                <span>{a.message}</span>
                <Link
                  href={a.href}
                  className="rounded-control font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
                >
                  Resolver
                </Link>
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <IntegrationsDirectory items={items} />
    </div>
  );
}
