/**
 * O que acontece no Clinicorp anda no CRM. Só para quem conversou, e só com o
 * que aconteceu depois de a pessoa virar contato: histórico antigo não move
 * ninguém. Cada fato chega aqui uma vez (novo ou com situação nova), então não
 * desfaz o que a equipe arrastou depois.
 */
import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import { moveLeadToStage } from "@/modules/crm/automatic-stage";
import { followFunnelEvent } from "@/modules/opportunities/follow";
import type { PersonRecord } from "./clinicorp-people";

export type RecordChange = { leadId: string; record: PersonRecord };

export async function reflectInCrm(tenantId: string, changes: RecordChange[]): Promise<void> {
  if (!changes.length) return;
  const leads = await prisma.lead.findMany({
    where: { tenantId, id: { in: [...new Set(changes.map((c) => c.leadId))] }, isTest: false, conversation: { isNot: null } },
    select: { id: true, createdAt: true },
  });
  const since = new Map(leads.map((lead) => [lead.id, lead.createdAt]));

  for (const { leadId, record } of [...changes].sort((a, b) => +a.record.happenedAt - +b.record.happenedAt)) {
    const entered = since.get(leadId);
    if (!entered || record.happenedAt < entered) continue;
    const move = (kind: "scheduled" | "attended" | "won", reason: "appointment_booked" | "appointment_attended" | "estimate_approved") =>
      moveLeadToStage(tenantId, leadId, kind, "system", { reason, key: `clinicorp:${record.kind}:${record.externalId}:${record.status}` });
    const funnel = (event: "no_show" | "quote_sent") => followFunnelEvent(tenantId, { leadId }, event);

    if (record.kind === "consulta") {
      if (record.status === "marcada") await move("scheduled", "appointment_booked");
      if (record.status === "realizada") await move("attended", "appointment_attended");
      if (record.status === "faltou") await funnel("no_show");
    } else if (record.status === "aberto") {
      // Orçamento só existe depois de a pessoa ser avaliada.
      await move("attended", "appointment_attended");
      await funnel("quote_sent");
    } else if (record.status === "aprovado") {
      await move("won", "estimate_approved");
      await openTreatment(tenantId, leadId, record);
    }
  }
}

/** No quadro com funis, o orçamento aprovado abre o negócio de Tratamento. */
async function openTreatment(tenantId: string, leadId: string, record: PersonRecord) {
  try {
    const stage = await prisma.pipelineStage.findFirst({
      where: {
        tenantId, systemKey: "in_treatment", archivedAt: null,
        pipeline: { key: "treatment", tenant: { crmEnabled: true, status: "active", funnelBoardEnabledAt: { not: null } } },
      },
      select: { id: true },
    });
    if (!stage) return;
    await prisma.opportunity.createMany({
      data: {
        tenantId, leadId, stageId: stage.id, title: record.title, valueCents: record.valueCents,
        source: "integration", externalProvider: "clinicorp", externalId: record.externalId,
      },
      skipDuplicates: true,
    });
  } catch {
    logProtectedFailure("[clinicorp] tratamento não aberto no funil");
  }
}
