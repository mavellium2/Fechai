import type { Metadata } from "next";
import Link from "next/link";
import { ChartNoAxesColumn, Timer } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { sessionCan, hasPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { conversationWhereForUnits, resolveUnitScope } from "@/modules/units/units";
import { readHandoffSla } from "@/modules/crm/handoff-sla";
import { crmSlaLabel, crmSlaLevel, crmWaitMinutes, type CrmSlaLimits } from "@/modules/crm/sla";
import { CRM_TIME_ZONE } from "@/modules/crm/board-filters";
import { formatInZone, timeInZone } from "@/modules/scheduling/time";
import { loadServiceQueue, QUEUE_AI_HOURS, type QueueCard } from "@/modules/service-queue/queue";
import { SERVICE_COLUMNS, type ServiceSituation } from "@/modules/service-queue/situation";
import { ViewSwitch } from "../ViewSwitch";
import { QueueActions } from "./QueueActions";
import { QueueRefresh } from "./QueueRefresh";

export const metadata: Metadata = { title: "Fila de atendimento" };

const SLA_TONE = {
  ok: "bg-success/10 text-success",
  alert: "bg-warn/10 text-warn",
  late: "bg-danger/10 text-danger",
  unknown: "bg-ink/5 text-neutral panel:bg-white/10 panel:text-white/60",
} as const;

/** Fila da recepção: quem está cuidando de cada conversa agora. */
export default async function ServiceQueuePage({ searchParams }: { searchParams: Promise<{ unidade?: string }> }) {
  const { tenantId, member } = await requirePagePermission("conversas:ver");
  const { unidade } = await searchParams;
  const units = await resolveUnitScope(tenantId, member, unidade);
  const now = new Date();
  const [columns, sla, tenant] = await Promise.all([
    loadServiceQueue({ tenantId, unitScope: conversationWhereForUnits(units), now }),
    readHandoffSla(tenantId),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { crmEnabled: true, status: true } }),
  ]);
  const crm = Boolean(tenant?.crmEnabled && tenant.status === "active") && hasPermission(member, "crm:ver");
  const canAttend = hasPermission(member, "conversas:atender");
  const canConfigure = crm && sessionCan(member, "crm:configurar");

  return (
    <div className="w-full min-w-0 space-y-5">
      <QueueRefresh />
      <PageHeader
        eyebrow="Conversas"
        title="Fila de atendimento"
        hint={`Quem está cuidando de cada conversa agora. Na coluna da IA aparecem os contatos que escreveram nas últimas ${QUEUE_AI_HOURS} horas.`}
        actions={<div className="flex flex-wrap items-center gap-2">
          <ViewSwitch active="fila" />
          {crm && <ButtonLink href="/crm/indicadores" variant="action"><ChartNoAxesColumn size={16} aria-hidden />Indicadores do transbordo</ButtonLink>}
          {canConfigure && <ButtonLink href="/crm/transbordo" variant="action"><Timer size={16} aria-hidden />Prazos do transbordo</ButtonLink>}
        </div>}
      />
      {units.units.length > 1 && (
        <FilterTabs accent="signal" label="Unidade" active={units.selected ?? ""}
          href={(key) => (key ? `/conversas/fila?unidade=${key}` : "/conversas/fila")}
          options={[{ key: "", label: units.restricted ? "Minhas unidades" : "Todas as unidades" }, ...units.units.map((unit) => ({ key: unit.id, label: unit.name }))]} />
      )}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        {columns.map((column) => {
          const meta = SERVICE_COLUMNS.find(({ key }) => key === column.key)!;
          return (
            <section key={column.key} aria-labelledby={`fila-${column.key}`}
              className={cn("min-w-0 space-y-3 rounded-xl bg-ink/[0.03] p-3 panel:bg-white/[0.04]", column.key === "waiting" && "max-md:order-first")}>
              <h2 id={`fila-${column.key}`} className="flex items-center justify-between gap-2 font-display text-sm font-semibold">
                {meta.title}
                <span className="rounded-full bg-ink/5 px-2 py-0.5 text-xs tabular-nums text-neutral panel:bg-white/10 panel:text-white/60">{column.total}</span>
              </h2>
              {column.cards.length === 0
                ? <p className="px-1 py-3 text-sm text-neutral panel:text-white/55">{meta.empty}</p>
                : <ul className="space-y-2">
                    {column.cards.map((card) => (
                      <li key={card.id}>
                        <QueueCardView card={card} situation={column.key} sla={sla} now={now} crm={crm} canAttend={canAttend} />
                      </li>
                    ))}
                  </ul>}
              {column.total > column.cards.length && (
                <p className="px-1 text-xs text-neutral panel:text-white/55">
                  Mostrando {column.cards.length} de {column.total}. <Link href="/conversas" className="text-signal underline">Ver na lista</Link>
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function QueueCardView({ card, situation, sla, now, crm, canAttend }: {
  card: QueueCard; situation: ServiceSituation; sla: CrmSlaLimits; now: Date; crm: boolean; canAttend: boolean;
}) {
  const minutes = crmWaitMinutes(card.waitingSince?.toISOString() ?? null, now.getTime());
  const attendant = situation === "ai" ? "Com a IA"
    : situation === "human" ? (card.attendant ? `Com ${card.attendant.name}` : "Com a equipe, sem nome registrado")
    : situation === "closed" && card.closedAt ? `Encerrado às ${timeInZone(card.closedAt, CRM_TIME_ZONE)}`
    : null;
  return (
    <Card className="space-y-2 p-3">
      <div className="min-w-0">
        <Link href={`/conversas?id=${card.id}`} prefetch={false} className="block truncate text-sm font-semibold text-ink hover:underline panel:text-white">{card.name}</Link>
        <p className="mt-1 line-clamp-2 text-xs text-neutral [overflow-wrap:anywhere] panel:text-white/60">{card.preview ?? "Sem mensagens"}</p>
      </div>
      {card.unanswered && <p className="text-xs font-medium">A IA não soube responder. A equipe precisa retornar.</p>}
      {situation === "waiting"
        ? <p className={cn("inline-block rounded-md px-2 py-1 text-xs font-medium", SLA_TONE[crmSlaLevel(minutes, sla)])}>{crmSlaLabel(minutes, sla)}</p>
        : <p className="text-xs font-medium text-ink panel:text-white/80">{attendant}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral panel:text-white/55">
        <time dateTime={card.lastActivityAt.toISOString()}>{formatInZone(card.lastActivityAt, CRM_TIME_ZONE)}</time>
        {crm && <Link href={`/crm?lead=${card.leadId}`} prefetch={false} className="text-signal underline">Ver no CRM</Link>}
      </p>
      {canAttend && <QueueActions id={card.id} name={card.name} situation={situation} assigned={Boolean(card.attendant)} />}
    </Card>
  );
}
