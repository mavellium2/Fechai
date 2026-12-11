import type { LossReason, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockCrmAdmission } from "@/modules/crm/admission";
import { eligibleCrmLead, writeLeadStage } from "@/modules/crm/lead-stage";
import { DEFAULT_PIPELINE_KEY } from "@/modules/crm/pipeline";
import { recordCrmTrail } from "@/modules/crm/trail";
import { CRM_TASK_MAX, CRM_TIME_ZONE } from "@/modules/crm/board-filters";
import { teamMemberWhere } from "@/modules/team/members";
import { dayKeyInZone, parseLocalDateTime } from "@/modules/scheduling/time";
import { isCalendarDate } from "@/lib/calendar-date";
import { attendanceColumn } from "./attendance";
import { isAttendanceColumn, leadKindFor } from "./migration-map";
import { LOSS_REASON_LABELS, OPPORTUNITY_NOTE_MAX } from "./labels";

type Db = Prisma.TransactionClient;
export type Pause = { reason: LossReason; note: string; nextContactOn: string };

export type MoveResult =
  | { status: "moved"; leadId: string; title: string; funnel: string; toColumn: string | null }
  | { status: "unchanged" }
  | { status: "not_found" }
  | { status: "conflict" }
  | { status: "loss_required" }
  | { status: "date_required" };

const activeBoard = { status: "active", crmEnabled: true, funnelBoardEnabledAt: { not: null } } as const;

const stageSelect = {
  id: true, name: true, systemKey: true, outcome: true, pipelineId: true,
  pipeline: { select: { key: true, kind: true } },
} satisfies Prisma.PipelineStageSelect;

/** A data do próximo contato precisa ser de hoje em diante; o lembrete cai às 9h. */
function nextContactAt(day: string, now: Date): Date | null {
  if (!isCalendarDate(day) || day < dayKeyInZone(now, CRM_TIME_ZONE)) return null;
  return parseLocalDateTime(day, "09:00", CRM_TIME_ZONE);
}

/**
 * Move uma oportunidade dentro do funil dela. Parar (etapa `lost`) exige motivo
 * e data do próximo contato, que vira lembrete. Na primeira avaliação, a etapa
 * do CRM atual acompanha, para relatórios e integrações. Quem atende a
 * conversa não muda.
 */
export async function moveOpportunity({ tenantId, userId, opportunityId, expectedStageId, stageId, pause, now = new Date() }: {
  tenantId: string; userId: string; opportunityId: string; expectedStageId: string; stageId: string; pause?: Pause; now?: Date;
}): Promise<MoveResult> {
  let trail: { leadId: string; from: string; to: string; loss?: string } | undefined;
  const result = await prisma.$transaction(async (db): Promise<MoveResult> => {
    await lockCrmAdmission(db, tenantId, "shared");
    const opportunity = await db.opportunity.findFirst({
      where: { id: opportunityId, tenantId, tenant: activeBoard },
      select: { id: true, leadId: true, title: true, stage: { select: stageSelect } },
    });
    if (!opportunity) return { status: "not_found" };
    const from = opportunity.stage;
    if (from.id === stageId) return { status: "unchanged" };
    if (from.id !== expectedStageId) return { status: "conflict" };
    let to = await db.pipelineStage.findFirst({ where: { id: stageId, tenantId, pipelineId: from.pipelineId, archivedAt: null }, select: stageSelect });
    if (!to) return { status: "not_found" };
    // Quem atende não muda arrastando: a coluna de atendimento segue a conversa.
    if (from.pipeline.key === "first_visit" && isAttendanceColumn(to.systemKey)) {
      const conversation = (await db.opportunity.findFirst({
        where: { id: opportunity.id, tenantId },
        select: { lead: { select: { conversation: { select: { needsHuman: true, agentPaused: true, assignedUserId: true, closedAt: true } } } } },
      }))?.lead.conversation;
      const real = attendanceColumn(conversation);
      if (real && real !== to.systemKey) {
        to = await db.pipelineStage.findFirst({ where: { tenantId, pipelineId: from.pipelineId, systemKey: real, archivedAt: null }, select: stageSelect }) ?? to;
      }
      if (to.id === from.id) return { status: "unchanged" };
    }

    const paused = to.outcome === "lost";
    const note = pause?.note.trim() ?? "";
    let dueAt: Date | null = null;
    if (paused) {
      if (!pause || !(pause.reason in LOSS_REASON_LABELS) || note.length > OPPORTUNITY_NOTE_MAX || note.includes("\0")) return { status: "loss_required" };
      dueAt = nextContactAt(pause.nextContactOn, now);
      if (!dueAt) return { status: "date_required" };
    }
    const changed = await db.opportunity.updateMany({
      where: { id: opportunity.id, tenantId, stageId: from.id },
      data: {
        stageId: to.id, stageChangedAt: now, closedAt: to.outcome === "open" ? null : now,
        lossReason: paused ? pause!.reason : null, lossNote: paused ? note || null : null,
      },
    });
    if (!changed.count) return { status: "conflict" };
    const label = paused ? LOSS_REASON_LABELS[pause!.reason] : undefined;
    if (dueAt) {
      await db.leadTask.create({ data: { tenantId, leadId: opportunity.leadId, opportunityId: opportunity.id, dueAt, assignedUserId: userId,
        text: `Retomar ${opportunity.title}: ${label}${note ? ` — ${note}` : ""}`.slice(0, CRM_TASK_MAX) } });
    }
    await syncLeadStage(db, { tenantId, userId, leadId: opportunity.leadId, opportunityId: opportunity.id,
      funnel: from.pipeline.key, column: to.systemKey, lossLabel: label, note });
    trail = { leadId: opportunity.leadId, from: from.name, to: to.name, loss: label };
    return { status: "moved", leadId: opportunity.leadId, title: opportunity.title, funnel: from.pipeline.key, toColumn: to.systemKey };
  }, { isolationLevel: "ReadCommitted" });
  if (trail) {
    await recordCrmTrail({
      tenantId, leadId: trail.leadId, actor: { kind: "user", userId },
      event: trail.loss ? "crm.lost_reason_set" : "crm.stage_changed",
      meta: { fromStage: trail.from, toStage: trail.to, ...(trail.loss ? { lossReason: trail.loss } : {}) },
    });
  }
  return result;
}

/** Relatórios e integrações ainda leem a etapa do lead; ela segue a primeira avaliação atual. */
async function syncLeadStage(db: Db, input: {
  tenantId: string; userId: string; leadId: string; opportunityId: string; funnel: string; column: string | null; lossLabel?: string; note: string;
}) {
  const { tenantId, userId, leadId } = input;
  if (input.funnel !== "first_visit") return;
  const primary = await db.opportunity.findFirst({
    where: { tenantId, leadId, stage: { pipeline: { key: "first_visit" } } },
    orderBy: [{ openedAt: "desc" }, { id: "desc" }], select: { id: true },
  });
  if (primary?.id !== input.opportunityId) return;
  const lead = await db.lead.findFirst({
    where: eligibleCrmLead(tenantId, leadId),
    select: { stageId: true, updatedAt: true, conversation: { select: { needsHuman: true, agentPaused: true, assignedUserId: true } } },
  });
  if (!lead) return;
  const kind = leadKindFor(input.column);
  if (!kind) return;
  const stage = await db.pipelineStage.findFirst({ where: { tenantId, kind, archivedAt: null, pipeline: { key: DEFAULT_PIPELINE_KEY } }, select: { id: true } });
  if (!stage) return;
  await writeLeadStage(db, { tenantId, leadId, stageId: stage.id, source: "user", userId,
    ...(kind === "lost" ? { lossReasonLabel: input.lossLabel, lossReasonNote: input.note || undefined } : {}) }, lead);
}

/** Novo negócio para um contato que já existe, na primeira coluna aberta do funil. */
export async function createOpportunity({ tenantId, leadId, funnelKey, title, previousOpportunityId, userId }: {
  tenantId: string; userId: string; leadId: string; funnelKey: string; title: string; previousOpportunityId?: string;
}): Promise<{ status: "created"; id: string } | { status: "not_found" }> {
  const [lead, stage, previous] = await Promise.all([
    prisma.lead.findFirst({ where: { ...eligibleCrmLead(tenantId, leadId), tenant: activeBoard }, select: { id: true } }),
    prisma.pipelineStage.findFirst({
      where: { tenantId, archivedAt: null, outcome: "open", pipeline: { key: funnelKey, kind: { not: null }, active: true } },
      orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true },
    }),
    previousOpportunityId ? prisma.opportunity.findFirst({ where: { id: previousOpportunityId, tenantId, leadId }, select: { id: true } }) : null,
  ]);
  const actor = await prisma.user.findFirst({ where: { id: userId, ...teamMemberWhere(tenantId) }, select: { id: true } });
  if (!lead || !stage || !actor || (previousOpportunityId && !previous)) return { status: "not_found" };
  const created = await prisma.opportunity.create({
    data: { tenantId, leadId, stageId: stage.id, title, previousOpportunityId: previous?.id }, select: { id: true },
  });
  return { status: "created", id: created.id };
}

export async function updateOpportunity({ tenantId, opportunityId, title, interest, valueCents, ownerUserId }: {
  tenantId: string; opportunityId: string; title: string; interest: string | null; valueCents: number | null;
  /** `undefined` mantém o responsável atual; `null` tira. */
  ownerUserId?: string | null;
}): Promise<boolean> {
  if (ownerUserId && !await prisma.user.findFirst({ where: { ...teamMemberWhere(tenantId), id: ownerUserId }, select: { id: true } })) return false;
  const { count } = await prisma.opportunity.updateMany({
    where: { id: opportunityId, tenantId, tenant: activeBoard }, data: { title, interest, valueCents, ownerUserId },
  });
  return count > 0;
}
