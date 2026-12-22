import Link from "next/link";
import { InfoHint } from "@/components/ui/info-hint";
import { isEncryptionConfigured } from "@/lib/crypto";
import { relativeTime } from "@/lib/format";
import { getClinicorpStatus, listClinicorpBusinesses } from "@/modules/scheduling/clinicorp";
import { clinicorpImportStatus } from "@/modules/scheduling/clinicorp-import-status";
import { getCalendarFeatures } from "@/modules/scheduling/features";
import { getCalendarIntegration, isGoogleCalendarConfigured } from "@/modules/scheduling/google";
import { getIcloudStatus, listIcloudCalendars } from "@/modules/scheduling/icloud";
import { CalendarFeatureToggles } from "./CalendarFeatureToggles";
import { ClinicorpCard, type ClinicorpState } from "./ClinicorpCard";
import { GoogleCalendarCard, type GoogleState } from "./GoogleCalendarCard";
import { IcloudCalendarCard, type IcloudState } from "./IcloudCalendarCard";

type GoogleRow = Awaited<ReturnType<typeof getCalendarIntegration>>;
type ClinicorpRow = Awaited<ReturnType<typeof getClinicorpStatus>>;
type IcloudRow = Awaited<ReturnType<typeof getIcloudStatus>>;

function googleStateOf(row: GoogleRow): GoogleState {
  if (!isGoogleCalendarConfigured()) return { configured: false };
  return row
    ? { configured: true, connected: true, accountEmail: row.accountEmail, syncEnabled: row.syncEnabled }
    : { configured: true, connected: false };
}

// As clínicas do assinante são uma chamada de rede ao Clinicorp — só quando
// há conexão de pé para consultar.
// Quem atua só em algumas unidades não acompanha a importação da conta.
async function clinicorpStateOf(tenantId: string, row: ClinicorpRow, wholeAccount: boolean): Promise<ClinicorpState> {
  if (!row) return { connected: false };
  return {
    connected: true,
    subscriberId: row.subscriberId,
    history: wholeAccount ? await clinicorpImportStatus(tenantId) : null,
    businessId: row.businessId,
    dentistId: row.dentistId,
    categoryDescription: row.categoryDescription,
    syncEnabled: row.syncEnabled,
    checkAvailability: row.checkAvailability,
    lastError: row.lastError,
    // Calculado aqui, não no cliente: "há 3 horas" com o relógio do
    // navegador divergiria do HTML do servidor na hidratação.
    lastErrorWhen: row.lastErrorAt ? relativeTime(row.lastErrorAt) : null,
    businesses: await listClinicorpBusinesses(tenantId),
  };
}

// A lista de calendários é uma chamada de rede ao iCloud — só com conexão de pé
// e senha ainda válida (com a senha revogada nem vale chamar a Apple).
async function icloudStateOf(tenantId: string, row: IcloudRow): Promise<IcloudState> {
  if (!row) return { connected: false, encryptionReady: isEncryptionConfigured() };
  const authFailed = Boolean(row.authFailedAt);
  const list = authFailed ? null : await listIcloudCalendars(tenantId);
  return {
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
}

/** Lê o que a aba de calendários mostra. Só chame quando ela estiver aberta. */
export async function loadCalendarsTab(tenantId: string, wholeAccount: boolean) {
  const [features, googleRow, clinicorpRow, icloudRow] = await Promise.all([
    getCalendarFeatures(tenantId),
    getCalendarIntegration(tenantId),
    getClinicorpStatus(tenantId),
    getIcloudStatus(tenantId),
  ]);
  return {
    features,
    connected: { google: Boolean(googleRow), clinicorp: Boolean(clinicorpRow), icloud: Boolean(icloudRow) },
    googleState: features.googleEnabled ? googleStateOf(googleRow) : null,
    clinicorpState: features.clinicorpEnabled ? await clinicorpStateOf(tenantId, clinicorpRow, wholeAccount) : null,
    icloudState: features.icloudEnabled ? await icloudStateOf(tenantId, icloudRow) : null,
  };
}

export function CalendarsTab({ features, connected, googleState, clinicorpState, icloudState }: Awaited<ReturnType<typeof loadCalendarsTab>>) {
  return (
    <section className="space-y-3">
      {/* A explicação virou bolinha (os cards abaixo já mostram o toggle e
          o que fazer), mas o link para a Agenda continua clicável ao lado:
          um balão que fecha ao perder o foco não é lugar para navegação. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display flex items-center gap-1.5 text-lg font-semibold text-white">
          Calendários
          <InfoHint label="calendários">
            Habilite os calendários que sua conta usa e conecte cada um aqui. O que estiver
            ligado aparece como status na Agenda.
          </InfoHint>
        </h2>
        <Link
          href="/agenda"
          className="rounded-control font-mono text-micro uppercase tracking-[0.15em] text-white/60 underline underline-offset-4 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
        >
          Ver na Agenda
        </Link>
      </div>

      <CalendarFeatureToggles
        items={[
          {
            key: "google",
            name: "Google Agenda",
            description: "Espelha os horários marcados aqui na agenda do Google.",
            enabled: features.googleEnabled,
            connected: connected.google,
            unavailable: isGoogleCalendarConfigured()
              ? undefined
              : "Faltam as credenciais do Google no servidor desta instalação.",
          },
          {
            key: "icloud",
            name: "Calendário da Apple",
            description:
              "Envia os horários para o Calendário do iPhone e lê o que você já ocupou lá, para o agente não marcar em cima.",
            enabled: features.icloudEnabled,
            connected: connected.icloud,
            unavailable: isEncryptionConfigured()
              ? undefined
              : "Falta a chave de criptografia no servidor desta instalação.",
          },
          {
            key: "clinicorp",
            name: "Clinicorp",
            description:
              "Envia os horários para a sua agenda e consulta o que já está ocupado lá.",
            enabled: features.clinicorpEnabled,
            connected: connected.clinicorp,
            unavailable: isEncryptionConfigured()
              ? undefined
              : "Falta a chave de criptografia no servidor desta instalação.",
          },
        ]}
        // Cada formulário renderiza dentro do card do seu toggle: ligar e
        // configurar viraram um passo só, sem card solto embaixo.
        panels={{
          google: googleState ? <GoogleCalendarCard state={googleState} /> : null,
          clinicorp: clinicorpState ? <ClinicorpCard state={clinicorpState} /> : null,
          icloud: icloudState ? <IcloudCalendarCard state={icloudState} /> : null,
        }}
      />
    </section>
  );
}
