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
import { CatalogCard } from "./CatalogCard";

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

  return (
    <div className="w-full space-y-8">
      <PageHeader
        eyebrow="integracoes"
        title="Integrações"
        hint="Ligue os canais onde seu agente atende e os sistemas que ele usa. Escolha uma integração para configurar."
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

      <section aria-labelledby="grupo-mensagens" className="space-y-3">
        <h2 id="grupo-mensagens" className="font-display text-lg font-semibold text-white">
          Mensagens
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <CatalogCard
            name="WhatsApp por QR code"
            description="Conecte o número lendo um código no celular."
            icon={<MessageCircle size={18} className="text-success" />}
            href={INTEGRATION_ROUTES.whatsapp}
            status={cards.qr}
          />
          {metaEnabled && (
            <CatalogCard
              name="WhatsApp API oficial da Meta"
              description="Número oficial para conversas e Disparos."
              icon={<ShieldCheck size={18} className="text-iris" />}
              href={INTEGRATION_ROUTES.whatsapp}
              status={cards.meta}
            />
          )}
          <CatalogCard
            name="Botão no site"
            description="Um código para colar no site e atender nele."
            icon={<Globe size={18} className="text-iris" />}
            href={INTEGRATION_ROUTES.widget}
            status={cards.widget}
          />
          <CatalogCard
            name="Instagram Direct"
            description="Responder mensagens do Direct com o mesmo agente."
            icon={<AtSign size={18} className={ICON} />}
            href={INTEGRATION_ROUTES.instagram}
            status={cards.instagram}
          />
        </div>
      </section>

      <section id="agenda" aria-labelledby="grupo-agenda" className="scroll-mt-6 space-y-3">
        <h2 id="grupo-agenda" className="font-display text-lg font-semibold text-white">
          Agenda
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <CatalogCard
            name="Google Agenda"
            description="Espelha os horários marcados na agenda do Google."
            icon={<CalendarDays size={18} className={ICON} />}
            href={INTEGRATION_ROUTES.googleAgenda}
            status={cards.google}
          />
          <CatalogCard
            name="Calendário da Apple"
            description="Envia horários ao iPhone e lê o que já está ocupado."
            icon={<Smartphone size={18} className={ICON} />}
            href={INTEGRATION_ROUTES.apple}
            status={cards.apple}
          />
          <CatalogCard
            name="Clinicorp"
            description="Envia horários à sua agenda e consulta os ocupados."
            icon={<Stethoscope size={18} className={ICON} />}
            href={INTEGRATION_ROUTES.clinicorp}
            status={cards.clinicorp}
          />
        </div>
      </section>

      <section aria-labelledby="grupo-sistemas" className="space-y-3">
        <h2 id="grupo-sistemas" className="font-display text-lg font-semibold text-white">
          Sistemas externos
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <CatalogCard
            name="Bitrix24"
            description="Envia leads e agendamentos ao CRM do seu portal."
            icon={<Building2 size={18} className={ICON} />}
            href={INTEGRATION_ROUTES.bitrix24}
            status={cards.bitrix24}
          />
        </div>
      </section>
    </div>
  );
}
