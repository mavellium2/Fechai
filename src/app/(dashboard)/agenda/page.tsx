import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { after } from "next/server";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { parseScheduleConfig } from "@/modules/scheduling/config";
import { getCalendarIntegration } from "@/modules/scheduling/google";
import { getCalendarFeatures } from "@/modules/scheduling/features";
import { getClinicorpStatus, listClinicorpAgendas, type ClinicorpAgenda } from "@/modules/scheduling/clinicorp";
import { getIcloudStatus, listIcloudAgenda, type IcloudAgenda } from "@/modules/scheduling/icloud";
import { listMonthAppointments, listMonthAppointmentReschedules } from "@/modules/scheduling/repository";
import { loadAppointmentOriginHours } from "@/modules/reports/origin-hours";
import { clockInZone, todayInZone } from "@/lib/time";
import { agendaUnitScope, agendaVersion, monthDays, warmNeighborMonths } from "@/modules/scheduling/agenda-pulse";
import { leadWhereForUnits } from "@/modules/units/units";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { AgendaLiveRefresh } from "./AgendaLiveRefresh";
import { CalendarMonth } from "./CalendarMonth";
import { DayPanel } from "./DayPanel";
import { NewAppointmentDialog, type ContactOption } from "./NewAppointmentDialog";
import { AgendaNotices, ExternalAgendaAlerts } from "./AgendaAlerts";
import { loadReminderStatuses, sentClinicorpReminders } from "./agenda-data";
import { groupReschedulesByDay, monthEntries, type ExternalAgendas } from "./agenda-entries";
import { ALL_UNITS, agendaHint, agendaLinks, dayKeyOf, dayLabel, parseAgendaDate, type AgendaSearch } from "./agenda-params";
import { AgendaSupport } from "./AgendaSupport";
import { calendarSyncItems } from "./calendar-sync-items";

export const metadata: Metadata = { title: "Agenda" };

/** Espera uma promessa dentro de um `<Suspense>` e desenha com o valor. */
async function Await<T>({ promise, children }: { promise: Promise<T>; children: (value: T) => ReactNode | Promise<ReactNode> }) {
  return children(await promise);
}

/**
 * Agenda da conta: mês à esquerda, dia escolhido à direita.
 *
 * A ação "Agendar horário" existia como mock — trocava o status do lead e a
 * data combinada se perdia na conversa. Esta tela é o outro lado dela: o que o
 * agente marca no WhatsApp aparece aqui, junto do que foi marcado à mão.
 *
 * **Trocar de mês não espera o Clinicorp nem o iPhone.** A página sai com o que
 * está no nosso banco, e as agendas de lá (Clinicorp e Calendário da Apple)
 * entram juntas por streaming num `<Suspense>` com a chave do mês — chave nova
 * é o que faz o React mostrar o fallback na navegação, em vez de segurar a
 * tela antiga até um deles responder. Por isso calendário e dia são desenhados
 * duas vezes: com `agendas: null` (buscando) e com as agendas. Os meses
 * vizinhos já ficam aquecidos no cache do servidor (`after` +
 * `warmNeighborMonths`) e pré-carregados no navegador (`prefetch` em ‹ ›, ver
 * `CalendarMonth`). **Não mova a leitura de fora do Suspense.**
 */
export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<AgendaSearch>;
}) {
  const { tenantId, member } = await requirePagePermission("agenda:operar");
  const search = await searchParams;
  // SEG-07: a agenda de uma unidade, ou de todas as da pessoa. Quem atua só em
  // algumas unidades nunca vê as consultas nem as clínicas das outras.
  const unitView = await agendaUnitScope(tenantId, member, search.unidade);
  const unitParam = unitView.scope.selected;

  // Tudo que não depende do fuso sai junto com o agente: uma ida ao banco a
  // menos em série em cada troca de mês.
  const [primaryAgent, features, integration, clinicorp, icloud, contacts] = await Promise.all([
    // A configuração de horário do agente principal é a da conta: fuso e
    // duração padrão saem dela (ver módulo scheduling).
    prisma.agent.findFirst({
      where: { tenantId, archived: false },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        enabled: true,
        actions: { where: { key: "schedule_meeting" }, select: { enabled: true, config: true } },
      },
    }),
    getCalendarFeatures(tenantId),
    getCalendarIntegration(tenantId),
    getClinicorpStatus(tenantId),
    getIcloudStatus(tenantId),
    prisma.lead.findMany({
      where: { tenantId, isTest: false, ...leadWhereForUnits(unitView.scope) },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, name: true, phone: true, status: true },
    }),
  ]);

  const scheduleAction = primaryAgent?.actions[0];
  const config = parseScheduleConfig(scheduleAction?.config);
  const today = todayInZone(config.timezone);

  const { year, month, selectedDay } = parseAgendaDate(search, today);
  const { from, to } = monthDays(year, month);

  // Habilitado, com credencial legível e clínica escolhida: só então há o que
  // buscar lá. Sem isso a página nem entra no streaming.
  const clinicorpActive = Boolean(features.clinicorpEnabled && clinicorp?.businessId);
  // Começa já e NÃO é esperada aqui: entra pelo `<Suspense>` lá embaixo.
  const clinicorpAgenda: Promise<ClinicorpAgenda> = clinicorpActive
    ? listClinicorpAgendas(tenantId, from, to, config.timezone, unitView.businessIds)
    : Promise.resolve({ status: "off" });
  // Calendário da Apple: habilitado, com calendário escolhido e senha ainda
  // válida (revogada, a tela já avisa e não há o que ler).
  const icloudActive = Boolean(features.icloudEnabled && icloud?.calendarUrl && !icloud.authFailedAt);
  const icloudAgenda: Promise<IcloudAgenda> = icloudActive
    ? listIcloudAgenda(tenantId, from, to, config.timezone)
    : Promise.resolve({ status: "off" });
  const externalActive = clinicorpActive || icloudActive;
  const externalAgendas: Promise<ExternalAgendas> = Promise.all([clinicorpAgenda, icloudAgenda]);
  const [monthAppointments, reschedules] = await Promise.all([
    listMonthAppointments(tenantId, year, month, config.timezone, unitView.appointmentWhere),
    listMonthAppointmentReschedules(tenantId, year, month, config.timezone, unitView.appointmentWhere),
  ]);
  const { rows: monthRows, byDay } = monthAppointments;
  const historyByDay = groupReschedulesByDay(reschedules, config.timezone);
  const reminders = await loadReminderStatuses(tenantId, year, month, config.timezone);

  // Depois da resposta: o mês anterior e o seguinte ficam no cache, e o
  // clique em ‹ › não espera as agendas externas.
  if (externalActive) after(() => warmNeighborMonths(tenantId, year, month, config.timezone, unitView.businessIds));

  const { hrefFor, unitHref } = agendaLinks({ year, month, selectedDay, unitParam });
  const syncItems = calendarSyncItems({ features, google: integration, icloud, clinicorp });

  const contactOptions: ContactOption[] = contacts.map((c) => ({
    id: c.id,
    label: c.name ? `${c.name} · ${c.phone}` : c.phone,
  }));

  const selectedKey = selectedDay ? dayKeyOf({ year, month, day: selectedDay }) : null;
  // Só do dia aberto: é o único que a tela mostra, e a leitura nunca lança.
  const originByAppointment = await loadAppointmentOriginHours(tenantId, selectedKey ? byDay.get(selectedKey) ?? [] : []);
  const selectedLabel = selectedKey ? dayLabel(selectedKey) : null;

  const dialog = {
    contacts: contactOptions,
    defaultDate: selectedKey ?? dayKeyOf(today),
    defaultDuration: config.durationMinutes,
    durations: config.durations,
    requiresContact: Boolean(features.clinicorpEnabled && clinicorp?.syncEnabled),
    unitId: unitParam,
  };

  const local = {
    historyCount: reschedules.length,
    historyUpdate: reschedules.reduce<Date | null>((max, row) => !max || row.createdAt > max ? row.createdAt : max, null),
    reminderUpdate: reminders.lastUpdate,
    count: monthRows.length,
    lastUpdate: monthRows.reduce<Date | null>((max, row) => (!max || row.updatedAt > max ? row.updatedAt : max), null),
  };
  const renderedDate = new Date();
  const renderedAt = renderedDate.getTime();
  const updatedAt = clockInZone(renderedDate, config.timezone);

  // `agendas: null` = as externas ainda estão chegando (fallback do Suspense).
  const liveRefresh = (agendas: ExternalAgendas | null) => {
    // Do cache, a leitura pode ser de minutos atrás: vale a mais antiga, e a tela confere na hora.
    const fetched = agendas ? agendas.filter((a) => a.status === "ok").map((a) => (a as { fetchedAt: number }).fetchedAt) : [];
    return (
      <AgendaLiveRefresh
        year={year}
        month={month}
        version={agendas ? agendaVersion(local, agendas[0], agendas[1]) : null}
        dataAsOf={agendas ? (fetched.length ? Math.min(...fetched) : renderedAt) : null}
        updatedAt={updatedAt}
        unit={unitParam}
      />
    );
  };

  const monthView = (agendas: ExternalAgendas | null, reminderSentAt: Map<string, Date>) => {
    const { countByDay, entries, movedOnPhone } = monthEntries({
      agendas, month: monthAppointments, reschedules, historyByDay, selectedKey, timezone: config.timezone,
    });

    return (
      <>
        <ExternalAgendaAlerts agendas={agendas} />

        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <Card className="p-4 lg:p-6 lg:col-span-7 xl:col-span-7">
            <CalendarMonth
              year={year}
              month={month}
              selectedDay={selectedDay}
              today={today}
              countByDay={countByDay}
              hrefFor={hrefFor}
              busy={agendas === null}
            />
          </Card>

          <DayPanel
            label={selectedLabel}
            isToday={selectedDay === today.day && month === today.month && year === today.year}
            entries={entries}
            externalLoading={agendas === null}
            timezone={config.timezone}
            clinicorpEnabled={features.clinicorpEnabled}
            // Mesma regra do worker: lembrete só sai com a ação ligada.
            agentReminders={scheduleAction?.enabled && config.reminderEnabled ? config.reminders : []}
            location={config.location}
            reminderSentAt={reminderSentAt}
            confirmationStatuses={reminders.statuses}
            originByAppointment={originByAppointment}
            movedOnPhone={movedOnPhone}
            now={renderedDate}
            dialog={dialog}
          />
        </div>
      </>
    );
  };

  // A chave do mês é o que faz a navegação mostrar o fallback (o que já está
  // no banco) em vez de esperar o Clinicorp com a tela antiga congelada.
  const monthKey = `${year}-${month}`;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="agenda"
        title="Agenda"
        hint={agendaHint(clinicorpActive, icloudActive)}
        actions={
          <>
            {externalActive ? (
              <Suspense key={monthKey} fallback={liveRefresh(null)}>
                <Await promise={externalAgendas}>{(agendas) => liveRefresh(agendas)}</Await>
              </Suspense>
            ) : (
              liveRefresh([{ status: "off" }, { status: "off" }])
            )}
            <NewAppointmentDialog {...dialog} />
          </>
        }
      />

      {unitView.scope.units.length > 1 && (
        <FilterTabs
          options={[
            { key: ALL_UNITS, label: unitView.scope.restricted ? "Minhas unidades" : "Todas as unidades" },
            ...unitView.scope.units.map((unit) => ({ key: unit.id, label: unit.name })),
          ]}
          active={unitParam ?? ALL_UNITS}
          href={unitHref}
          label="Unidade"
        />
      )}

      <AgendaNotices google={search.google} primaryAgent={primaryAgent} actionEnabled={Boolean(scheduleAction?.enabled)} />

      {externalActive ? (
        <Suspense key={monthKey} fallback={monthView(null, new Map())}>
          <Await promise={externalAgendas}>
            {async (agendas) => monthView(agendas, await sentClinicorpReminders(tenantId, agendas[0]))}
          </Await>
        </Suspense>
      ) : (
        monthView([{ status: "off" }, { status: "off" }], new Map())
      )}

      <AgendaSupport config={config} agentId={primaryAgent?.id ?? null} syncItems={syncItems} contacts={contacts} />
    </div>
  );
}
