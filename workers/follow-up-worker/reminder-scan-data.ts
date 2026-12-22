import { Prisma } from "@prisma/client";
import { prisma } from "../../src/lib/prisma";
import { logProtectedFailure } from "../../src/lib/protected-log";
import { loadCampaignReminderOverrides, loadReminderPauses } from "../../src/modules/campaigns/active";
import type { ReminderPause } from "../../src/modules/campaigns/reminder-pause";
import { reconcileMirroredAppointments, type ReconcileResult } from "../../src/modules/scheduling/clinicorp-reconcile";
import { DEFAULT_REMINDER_MINUTES, type ScheduleConfig } from "../../src/modules/scheduling/config";
import { NOT_INSTAGRAM_PHONE } from "../../src/lib/contact-channel";

/** Uma consulta só, escolhida por alguém da equipe na agenda. */
export type ReminderTarget = {
  tenantId: string;
  id: string;
  startsAt: Date;
  appointmentWhere: Prisma.AppointmentWhereInput;
  operation: "send" | "manual";
  userId: string;
};

const syncedOrLocal = {
  OR: [{ clinicorpSync: null }, { clinicorpSync: { state: "synced" }, clinicorpAppointmentId: { not: null } }],
} satisfies Prisma.AppointmentWhereInput;

/** Filtros que a varredura e a conferência depois da reserva usam igual. */
export function reminderAppointmentFilters(target?: ReminderTarget): Prisma.AppointmentWhereInput[] {
  return [syncedOrLocal, ...(target ? [{ id: target.id, startsAt: target.startsAt }, target.appointmentWhere] : [])];
}

export type ReminderScan = Awaited<ReturnType<typeof loadReminderScan>>;
export type ReminderAppointment = ReminderScan["appointments"][number];

/** Tudo o que a varredura precisa ler antes de decidir. `null` em campanhas ou pausas = não deu para ler. */
export async function loadReminderScan(configByTenant: Map<string, ScheduleConfig>, now: Date, target?: ReminderTarget) {
  // Teto da busca: a maior antecedência configurada. Sem ele, a varredura
  // carregaria a agenda inteira do ano para descartar quase tudo em memória.
  // Uma consulta pode ter override próprio mais distante que o do agente, por
  // isso o teto considera os dois.
  // Campanha em vigor que desliga ou troca os lembretes dos leads dela. Os
  // lembretes desligados não são marcados como enviados: ficam suspensos e
  // voltam a ser avaliados quando a campanha termina (os que venceram nesse
  // meio-tempo são fechados como sempre, sem envio).
  const campaignRules = await loadCampaignReminderOverrides([...configByTenant.keys()], now).catch(() => {
    logProtectedFailure("[lembretes] campanhas indisponíveis; sem enviar a leads de campanha nesta volta");
    return null;
  });
  // Campanha que pausa os lembretes da conta inteira (`reminder-pause.ts`).
  // Sem conseguir ler, esta volta não envia nada; o envio explícito passa.
  const pauses: Map<string, ReminderPause[]> | null = target
    ? new Map()
    : await loadReminderPauses([...configByTenant.keys()], now).catch(() => {
        logProtectedFailure("[lembretes] pausas de campanha indisponíveis; sem enviar nesta volta");
        return null;
      });
  const configuredRules = [...configByTenant.values()]
    .filter((cfg) => cfg.reminderEnabled)
    .flatMap((cfg) => cfg.reminders)
    .concat([...(campaignRules?.values() ?? [])].flatMap((rules) => rules.customReminders));
  // Um horário fixo na véspera pode cair quase um dia antes do instante
  // "24 horas antes"; inclua essa margem na busca sem carregar o ano inteiro.
  const maxLeadMinutes = Math.max(0, ...configuredRules.map((r) =>
    r.minutesBefore + (r.sendTime ? 1440 : 0),
  ), [...configByTenant.values()].some((cfg) => cfg.reminderEnabled && cfg.clinicorpReminderRule?.enabled)
    ? 2 * DEFAULT_REMINDER_MINUTES : 0);

  // O Clinicorp pode ter remarcado ou cancelado o que o fechai espelhou lá. Isso
  // é conferido ANTES de ler as consultas, para o lembrete sair com o horário
  // de agora (`clinicorp-reconcile.ts`). Envio explícito de uma consulta só
  // (`target`) é escolha de uma pessoa e não espera essa conferência.
  const reconciled = new Map<string, ReconcileResult>();
  if (!target) {
    for (const [tenantId, cfg] of configByTenant) {
      reconciled.set(tenantId, await reconcileMirroredAppointments(tenantId, cfg.timezone, now));
    }
  }

  const tenantFilter = target?.tenantId ?? { in: [...configByTenant.keys()] };
  const appointments = await prisma.appointment.findMany({
    where: {
      // Pela conta, não pelo `agentId`: ver `loadAccountScheduleConfigs`.
      tenantId: tenantFilter,
      status: "scheduled",
      // Não envie uma confirmação por WhatsApp enquanto a criação externa
      // ainda estiver sendo concluída ou tiver sido recusada.
      AND: reminderAppointmentFilters(target),
      startsAt: { gte: now },
      // Conversa de teste não recebe lembrete: o sandbox usa telefone
      // sintético, mesma regra do follow-up e do grupo de handoff.
      lead: { isTest: false, phone: NOT_INSTAGRAM_PHONE },
      ...(target ? {} : { OR: [
        { startsAt: { lte: new Date(now.getTime() + maxLeadMinutes * 60_000) } },
        // Consulta com lembretes próprios: a antecedência dela pode ser maior
        // que qualquer uma do agente, então não cabe no teto acima.
        { reminderOverride: { not: Prisma.DbNull } },
      ] }),
    },
    include: {
      // A consulta marcada à mão não guarda `conversationId`: o canal do
      // paciente também vem da conversa do lead.
      lead: { include: { conversation: { select: { whatsappProvider: true, whatsappInstanceId: true, lastInboundAt: true } } } },
      conversation: { select: { variables: true, whatsappProvider: true, whatsappInstanceId: true, lastInboundAt: true } },
    },
  });

  // Consultas que já passaram e ainda tinham disparo pendente: fechar sem
  // enviar nada. É o caso do worker que ficou fora do ar — a janela passou
  // junto com a consulta, e avisar agora seria pior do que não avisar.
  // Fechar (em vez de ignorar) é o que impede reavaliá-las em todo ciclo.
  const overdue = await prisma.appointment.findMany({
    where: {
      tenantId: tenantFilter,
      ...(target ? { AND: [{ id: target.id, startsAt: target.startsAt }, target.appointmentWhere] } : {}),
      status: "scheduled",
      startsAt: { lt: now },
    },
    select: { id: true, tenantId: true, leadId: true, remindersSent: true, reminderOverride: true, startsAt: true, status: true },
  });

  return { campaignRules, pauses, reconciled, appointments, overdue };
}
