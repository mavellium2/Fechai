import { prisma } from "@/lib/prisma";
import { recordCrmTrail } from "@/modules/crm/trail";
import { followColumn, isAttendanceColumn, outsideProfile, type FunnelEvent } from "./migration-map";
import { attendanceColumn } from "./attendance";
import { ensureLeadOpportunities, MIGRATION_PROVIDER } from "./migration";
import { logProtectedFailure } from "@/lib/protected-log";

type Origin = { leadId?: string | null; conversationId?: string | null; appointmentId?: string | null };

async function leadOf(tenantId: string, { leadId, conversationId, appointmentId }: Origin): Promise<string | null> {
  if (leadId) return leadId;
  if (conversationId) return (await prisma.conversation.findFirst({ where: { id: conversationId, tenantId }, select: { leadId: true } }))?.leadId ?? null;
  if (appointmentId) return (await prisma.appointment.findFirst({ where: { id: appointmentId, tenantId }, select: { leadId: true } }))?.leadId ?? null;
  return null;
}

/** A primeira avaliação que vale para o contato: a mais recente. */
export function primaryOpportunity(tenantId: string, leadId: string) {
  return prisma.opportunity.findFirst({
    where: { tenantId, leadId, stage: { pipeline: { key: "first_visit" } } },
    orderBy: [{ openedAt: "desc" }, { id: "desc" }],
    select: { id: true, externalProvider: true, stage: { select: { name: true, systemKey: true, pipelineId: true } } },
  });
}

/**
 * Efeito secundário do atendimento e da agenda no quadro com funis. Só para
 * contas com o quadro ligado e nunca impede a operação que originou o evento.
 */
export async function followFunnelEvent(tenantId: string, origin: Origin, event: FunnelEvent): Promise<void> {
  try {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { funnelBoardEnabledAt: true } });
    if (!tenant?.funnelBoardEnabledAt) return;
    const leadId = await leadOf(tenantId, origin);
    if (!leadId) return;
    await ensureLeadOpportunities(tenantId, [leadId]);
    const [lead, current] = await Promise.all([
      prisma.lead.findFirst({ where: { id: leadId, tenantId }, select: { disqualifiedAt: true } }),
      primaryOpportunity(tenantId, leadId),
    ]);
    if (!current) return;
    const column = current.stage.systemKey;
    // Marcado como fora do perfil sem ter avançado: sai do funil.
    if (event === "lost" && outsideProfile("ai", Boolean(lead?.disqualifiedAt))) {
      if (current.externalProvider === MIGRATION_PROVIDER && (column === "new_interest" || isAttendanceColumn(column))) {
        await prisma.opportunity.deleteMany({ where: { id: current.id, tenantId } });
      }
      return;
    }
    let next = followColumn(column, event);
    if (!next) return;
    // Quem atende vem da conversa, não do evento, para não errar com acontecimentos fora de ordem.
    if (isAttendanceColumn(next)) {
      const conversation = await prisma.conversation.findFirst({ where: { tenantId, leadId }, select: { needsHuman: true, agentPaused: true, assignedUserId: true, closedAt: true } });
      next = attendanceColumn(conversation) ?? next;
      if (next === column) return;
    }
    if (isAttendanceColumn(next) && event === "booking_canceled") {
      const another = await prisma.appointment.findFirst({ where: { tenantId, leadId, status: "scheduled", startsAt: { gt: new Date() } }, select: { id: true } });
      if (another) return;
    }
    const stage = await prisma.pipelineStage.findFirst({
      where: { tenantId, pipelineId: current.stage.pipelineId, systemKey: next, archivedAt: null },
      select: { id: true, name: true, outcome: true },
    });
    if (!stage) return;
    const now = new Date();
    const lost = stage.outcome === "lost";
    await prisma.opportunity.updateMany({
      where: { id: current.id, tenantId },
      data: { stageId: stage.id, stageChangedAt: now, closedAt: stage.outcome === "open" ? null : now,
        lossReason: lost ? "other" : null, lossNote: lost ? "Registrado pelo atendimento" : null },
    });
    await recordCrmTrail({ tenantId, leadId, event: "crm.stage_changed", actor: { kind: "system" },
      meta: { fromStage: current.stage.name, toStage: stage.name } });
  } catch {
    logProtectedFailure("[funis] acontecimento não refletido na oportunidade");
  }
}
