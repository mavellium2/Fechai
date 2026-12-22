import type { getClinicorpStatus } from "@/modules/scheduling/clinicorp";
import type { getCalendarFeatures } from "@/modules/scheduling/features";
import { isGoogleCalendarConfigured, type getCalendarIntegration } from "@/modules/scheduling/google";
import type { getIcloudStatus } from "@/modules/scheduling/icloud";
import type { CalendarSyncItem } from "./CalendarSyncStatus";

type Icloud = Awaited<ReturnType<typeof getIcloudStatus>>;
type Clinicorp = Awaited<ReturnType<typeof getClinicorpStatus>>;

function icloudProblem(icloud: Icloud): string | null {
  if (!icloud) return null;
  // Senha revogada para tudo (inclusive a leitura); fora isso, o último erro do espelho.
  if (icloud.authFailedAt) return "A senha de app foi revogada ou o Apple ID mudou. Reconecte para voltar a enviar horários.";
  return icloud.connectionError ?? icloud.lastError
    ?? (!icloud.calendarUrl ? "Escolha o calendário que recebe os horários em Integrações." : null);
}

function clinicorpProblem(clinicorp: Clinicorp): string | null {
  return clinicorp?.lastError ?? (clinicorp && !clinicorp.businessId ? "Escolha a clínica em Integrações." : null);
}

/**
 * Só o ESTADO das integrações: conectar e configurar é em /integracoes.
 * Quem olha a agenda quer saber "o que eu marcar agora chega na clínica?".
 */
export function calendarSyncItems({ features, google, icloud, clinicorp }: {
  features: Awaited<ReturnType<typeof getCalendarFeatures>>;
  google: Awaited<ReturnType<typeof getCalendarIntegration>>;
  icloud: Icloud;
  clinicorp: Clinicorp;
}): CalendarSyncItem[] {
  const items: CalendarSyncItem[] = [];
  if (features.googleEnabled && isGoogleCalendarConfigured()) {
    items.push({
      key: "google",
      name: "Google Agenda",
      connected: Boolean(google),
      sending: Boolean(google?.syncEnabled),
      // O Google é espelho de mão única: só enviamos eventos para lá.
      receiving: false,
    });
  }
  if (features.icloudEnabled) {
    items.push({
      key: "icloud",
      name: "Calendário da Apple",
      connected: Boolean(icloud),
      sending: Boolean(icloud?.syncEnabled && icloud.calendarUrl),
      receiving: Boolean(icloud?.checkAvailability),
      error: icloudProblem(icloud),
    });
  }
  if (features.clinicorpEnabled) {
    items.push({
      key: "clinicorp",
      name: "Clinicorp",
      connected: Boolean(clinicorp),
      sending: Boolean(clinicorp?.syncEnabled),
      receiving: Boolean(clinicorp?.checkAvailability),
      error: clinicorpProblem(clinicorp),
    });
  }
  return items;
}
