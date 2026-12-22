import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isEncryptionConfigured } from "@/lib/crypto";
import { relativeTime } from "@/lib/format";
import { getCalendarFeatures, type CalendarFeatureKey } from "@/modules/scheduling/features";
import { isGoogleCalendarConfigured } from "@/modules/scheduling/google";
import { getClinicorpStatus, listClinicorpBusinesses } from "@/modules/scheduling/clinicorp";
import { getIcloudStatus, listIcloudCalendars } from "@/modules/scheduling/icloud";
import { clinicorpImportStatus } from "@/modules/scheduling/clinicorp-import-status";
import { unitsOfMember } from "@/modules/units/units";
import { CalendarFeatureToggles } from "../CalendarFeatureToggles";
import { GoogleCalendarCard, type GoogleState } from "../GoogleCalendarCard";
import { ClinicorpCard, type ClinicorpState } from "../ClinicorpCard";
import { IcloudCalendarCard, type IcloudState } from "../IcloudCalendarCard";
import { IntegrationShell } from "./IntegrationShell";

const COPY: Record<CalendarFeatureKey, { title: string; name: string; description: string; hint: string }> = {
  google: {
    title: "Google Agenda",
    name: "Google Agenda",
    description: "Espelha os horários marcados aqui na agenda do Google.",
    hint: "Conecte a conta do Google para que os horários marcados pelo agente apareçam na sua agenda.",
  },
  icloud: {
    title: "Calendário da Apple",
    name: "Calendário da Apple",
    description:
      "Envia os horários para o Calendário do iPhone e lê o que você já ocupou lá, para o agente não marcar em cima.",
    hint: "Conecte o iCloud para enviar os horários ao iPhone e respeitar o que você já ocupou lá.",
  },
  clinicorp: {
    title: "Clinicorp",
    name: "Clinicorp",
    description: "Envia os horários para a sua agenda e consulta o que já está ocupado lá.",
    hint: "Conecte o Clinicorp para enviar horários e consultar a disponibilidade da clínica.",
  },
};

/**
 * Tela de UM calendário. Carrega só os dados dele — nada dos outros dois —,
 * e a leitura de rede (clínicas do Clinicorp, calendários do iCloud) só
 * acontece com a integração habilitada e conectada.
 */
export async function CalendarIntegrationScreen({ feature }: { feature: CalendarFeatureKey }) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const copy = COPY[feature];

  let featuresFailed = false;
  const features = await getCalendarFeatures(tenantId, () => {
    featuresFailed = true;
  });
  const enabled =
    feature === "google" ? features.googleEnabled : feature === "icloud" ? features.icloudEnabled : features.clinicorpEnabled;

  if (featuresFailed) {
    return (
      <IntegrationShell tenantId={tenantId} impersonating={member.impersonating} title={copy.title} hint={copy.hint}>
        <Alert tone="warn" title="Não disponível na sua conta">
          Não foi possível ler as configurações de calendário da sua conta agora. Tente novamente em
          instantes ou fale com o suporte.
        </Alert>
      </IntegrationShell>
    );
  }

  let connected = false;
  let unavailable: string | undefined;
  let panel: React.ReactNode = null;
  const needsEncryption = "Falta a chave de criptografia no servidor desta instalação.";

  if (feature === "google") {
    const row = await prisma.calendarIntegration.findUnique({ where: { tenantId } });
    connected = Boolean(row);
    unavailable = isGoogleCalendarConfigured() ? undefined : "Faltam as credenciais do Google no servidor desta instalação.";
    if (enabled) {
      const state: GoogleState = !isGoogleCalendarConfigured()
        ? { configured: false }
        : row
          ? { configured: true, connected: true, accountEmail: row.accountEmail, syncEnabled: row.syncEnabled }
          : { configured: true, connected: false };
      panel = <GoogleCalendarCard state={state} />;
    }
  } else if (feature === "clinicorp") {
    const row = await getClinicorpStatus(tenantId);
    connected = Boolean(row);
    unavailable = isEncryptionConfigured() ? undefined : needsEncryption;
    if (enabled) {
      // As clínicas do assinante são uma chamada de rede ao Clinicorp — só com conexão de pé.
      const state: ClinicorpState = row
        ? {
            connected: true,
            subscriberId: row.subscriberId,
            history: (await unitsOfMember(tenantId, member.userId, member.teamRole))
              ? null
              : await clinicorpImportStatus(tenantId),
            businessId: row.businessId,
            dentistId: row.dentistId,
            categoryDescription: row.categoryDescription,
            syncEnabled: row.syncEnabled,
            checkAvailability: row.checkAvailability,
            lastError: row.lastError,
            // Calculado aqui, não no cliente: o relógio do navegador divergiria do HTML do servidor.
            lastErrorWhen: row.lastErrorAt ? relativeTime(row.lastErrorAt) : null,
            businesses: await listClinicorpBusinesses(tenantId),
          }
        : { connected: false };
      panel = <ClinicorpCard state={state} />;
    }
  } else {
    const row = await getIcloudStatus(tenantId);
    connected = Boolean(row);
    unavailable = isEncryptionConfigured() ? undefined : needsEncryption;
    if (enabled) {
      let state: IcloudState;
      if (row) {
        // Com a senha revogada nem vale chamar a Apple.
        const authFailed = Boolean(row.authFailedAt);
        const list = authFailed ? null : await listIcloudCalendars(tenantId);
        state = {
          connected: true,
          encryptionReady: isEncryptionConfigured(),
          appleIdHint: row.appleIdHint,
          calendarUrl: row.calendarUrl,
          busyCalendarUrls: row.busyCalendarUrls,
          calendars: list?.ok ? list.data.map((c) => ({ url: c.url, name: c.name })) : null,
          syncEnabled: row.syncEnabled,
          checkAvailability: row.checkAvailability,
          authFailed,
          lastError: row.lastError,
          lastErrorWhen: row.lastErrorAt ? relativeTime(row.lastErrorAt) : null,
          connectionError: row.connectionError,
        };
      } else {
        state = { connected: false, encryptionReady: isEncryptionConfigured() };
      }
      panel = <IcloudCalendarCard state={state} />;
    }
  }

  return (
    <IntegrationShell tenantId={tenantId} impersonating={member.impersonating} title={copy.title} hint={copy.hint}>
      <section className="space-y-3">
        <div className="flex justify-end">
          <Link
            href="/agenda"
            className="rounded-control font-mono text-micro uppercase tracking-[0.15em] text-white/60 underline underline-offset-4 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
          >
            Ver na Agenda
          </Link>
        </div>
        <CalendarFeatureToggles
          items={[{ key: feature, name: copy.name, description: copy.description, enabled, connected, unavailable }]}
          panels={{ [feature]: panel }}
        />
        {!enabled && !unavailable && (
          <Card className="p-4">
            <p className="text-sm text-white/60">
              Esta integração está desligada na sua conta. Ligue o interruptor acima para configurá-la.
            </p>
          </Card>
        )}
      </section>
    </IntegrationShell>
  );
}
