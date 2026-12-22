import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { listClinicorpAgendas, type ClinicorpAgenda } from "./clinicorp";
import { appointmentWhereForUnits, clinicorpBusinessesFor, resolveUnitScope, type UnitScope } from "@/modules/units/units";
import { listIcloudAgenda, type IcloudAgenda } from "./icloud";
import { parseScheduleConfig } from "./config";
import { clockInZone, monthRangeUtc } from "@/lib/time";

/**
 * "A agenda deste mês mudou?" — o que a `/agenda` ao vivo pergunta a cada 15s.
 *
 * Refazer a página inteira a cada volta (o primeiro desenho do ao vivo) segurava
 * a tela: `router.refresh()` entra na fila do roteador, e um clique num dia
 * esperava a releitura do Clinicorp terminar. Agora o cliente pergunta só a
 * versão, fora dessa fila, e refaz a página apenas quando ela mudou.
 *
 * A versão tem que sair **igual** na página e na rota, senão a tela se refaz em
 * loop: as duas passam pelo mesmo `agendaVersion`.
 */

/**
 * O recorte da agenda por unidade (SEG-07): as consultas das unidades e as
 * clínicas do Clinicorp que elas usam. A página e o pulso calculam pela mesma
 * função, senão a versão nunca bate e a tela se refaz a cada volta.
 */
export type AgendaScope = {
  appointmentWhere: Prisma.AppointmentWhereInput;
  /** Clínicas do Clinicorp lidas; `null` = a da integração. */
  businessIds: (string | null)[];
};

/** A conta inteira, como antes das unidades. */
export const WHOLE_AGENDA: AgendaScope = { appointmentWhere: {}, businessIds: [null] };

export async function agendaUnitScope(
  tenantId: string,
  member: { userId: string; teamRole: string },
  requested?: string | null,
): Promise<AgendaScope & { scope: UnitScope }> {
  const scope = await resolveUnitScope(tenantId, member, requested);
  return { scope, appointmentWhere: appointmentWhereForUnits(scope), businessIds: clinicorpBusinessesFor(scope, scope.units) };
}

/** Primeiro e último dia do mês, como o Clinicorp recebe (`from`/`to` inclusivos). */
export function monthDays(year: number, month: number): { from: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` };
}

/**
 * Deixa o mês anterior e o seguinte no cache do Clinicorp e do Calendário da
 * Apple (sem `fresh`: o que já está lá não é relido). Roda em `after()`, depois
 * da resposta: o clique em ‹ › acha a agenda de lá pronta. Nunca lança.
 */
export async function warmNeighborMonths(
  tenantId: string, year: number, month: number, timeZone: string, businessIds: (string | null)[] = [null],
): Promise<void> {
  const neighbors = [
    month === 1 ? { y: year - 1, m: 12 } : { y: year, m: month - 1 },
    month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 },
  ];
  await Promise.all(neighbors.map(({ y, m }) => {
    const { from, to } = monthDays(y, m);
    return Promise.all([
      listClinicorpAgendas(tenantId, from, to, timeZone, businessIds),
      listIcloudAgenda(tenantId, from, to, timeZone),
    ]);
  }));
}

/**
 * Impressão digital do que a agenda desenha: compromissos do fechai (quantos e
 * a última alteração — status, horário e exclusão mudam um dos dois) e as
 * consultas do Clinicorp. A ordem das consultas não entra: duas no mesmo
 * horário podem vir trocadas de uma leitura para outra sem nada ter mudado.
 *
 * O Calendário da Apple só entra na impressão quando existe (`icloud` ausente
 * ou `off`): a versão de uma conta sem iCloud é exatamente a de antes dele.
 */
export function agendaVersion(
  local: { count: number; lastUpdate: Date | null; reminderUpdate?: Date | null; historyCount?: number; historyUpdate?: Date | null },
  clinicorp: ClinicorpAgenda,
  icloud?: IcloudAgenda,
): string {
  const parts = [`fechai:${local.count}:${local.lastUpdate?.getTime() ?? 0}`, `clinicorp:${clinicorp.status}`];
  if ("reminderUpdate" in local) parts.push(`confirmations:${local.reminderUpdate?.getTime() ?? 0}`);
  if ("historyCount" in local) parts.push(`history:${local.historyCount}:${local.historyUpdate?.getTime() ?? 0}`);
  if (clinicorp.status === "ok") {
    parts.push(
      `skipped:${clinicorp.skipped}`,
      ...clinicorp.items
        .map((i) =>
          [i.id, i.startsAt.getTime(), i.endsAt?.getTime() ?? "", i.patientName, i.professional ?? "", i.phone ?? "", i.notes ?? "", Boolean(i.canceled)].join("\u0001"),
        )
        .sort(),
    );
  }
  if (clinicorp.status === "error") parts.push(clinicorp.error);
  if (icloud && icloud.status !== "off") {
    parts.push(`icloud:${icloud.status}`);
    if (icloud.status === "ok") {
      parts.push(
        `icloud-skipped:${icloud.skipped}:${icloud.truncated}`,
        ...icloud.items
          .map((i) => [i.uid, i.startsAt.getTime(), i.endsAt?.getTime() ?? "", i.allDay, i.title, i.calendarName, i.free].join(""))
          .sort(),
      );
    } else parts.push(icloud.error);
  }
  return createHash("sha1").update(parts.join("\u0002")).digest("hex").slice(0, 16);
}

/** Fuso da agenda: o do agente principal, mesma escolha da página. */
async function agendaTimezone(tenantId: string): Promise<string> {
  const agent = await prisma.agent.findFirst({
    where: { tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { actions: { where: { key: "schedule_meeting" }, select: { config: true } } },
  });
  return parseScheduleConfig(agent?.actions[0]?.config).timezone;
}

/**
 * A versão atual do mês, com o Clinicorp relido de verdade (`fresh`) e o
 * Calendário da Apple conferido pelo `getctag` (relê só o que mudou). Essas
 * leituras reabastecem o cache, então a página refeita logo depois já nasce com
 * elas, sem outra chamada.
 */
export async function readAgendaPulse(
  tenantId: string,
  year: number,
  month: number,
  { appointmentWhere, businessIds }: AgendaScope = WHOLE_AGENDA,
): Promise<{ version: string; checkedAt: string }> {
  const timezone = await agendaTimezone(tenantId);
  const { start, end } = monthRangeUtc(year, month, timezone);
  const { from, to } = monthDays(year, month);
  const [local, clinicorp, icloud, confirmations, history] = await Promise.all([
    // Mesmo filtro de `listMonthAppointments`.
    prisma.appointment.aggregate({
      where: { tenantId, AND: [appointmentWhere], startsAt: { gte: start, lt: end } },
      _count: { _all: true },
      _max: { updatedAt: true },
    }),
    listClinicorpAgendas(tenantId, from, to, timezone, businessIds, { fresh: true }),
    listIcloudAgenda(tenantId, from, to, timezone, { fresh: true }),
    prisma.reminderDispatch.aggregate({
      where: { tenantId, startsAt: { gte: start, lt: end }, OR: [
        { sourceKey: { startsWith: "appointment:" } }, { sourceKey: { startsWith: "clinicorp:" } },
      ] },
      _max: { updatedAt: true },
    }),
    prisma.appointmentReschedule.aggregate({ where: { tenantId, appointment: { tenantId, AND: [appointmentWhere] }, startsAt: { gte: start, lt: end } }, _count: { _all: true }, _max: { createdAt: true } }),
  ]);
  return {
    version: agendaVersion({ count: local._count._all, lastUpdate: local._max.updatedAt, reminderUpdate: confirmations._max.updatedAt,
      historyCount: history._count._all, historyUpdate: history._max.createdAt }, clinicorp, icloud),
    checkedAt: clockInZone(new Date(), timezone),
  };
}
