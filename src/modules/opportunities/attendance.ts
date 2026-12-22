import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import { serviceSituation } from "@/modules/service-queue/situation";
import { ATTENDANCE_COLUMNS, isAttendanceColumn, type AttendanceColumn } from "./migration-map";

type Fields = { needsHuman: boolean; agentPaused: boolean; assignedUserId: string | null; closedAt?: Date | null };

/** A coluna de atendimento que a conversa pede agora; sem conversa, nenhuma. */
export function attendanceColumn(conversation: Fields | null | undefined): AttendanceColumn | null {
  if (!conversation) return null;
  const situation = serviceSituation({ ...conversation, closedAt: conversation.closedAt ?? null });
  return situation === "waiting" ? "waiting_team" : situation === "human" ? "with_team" : "with_ai";
}

/**
 * Garante as colunas de atendimento na Primeira avaliação das contas que já
 * tinham o funil com "Em conversa": a etapa antiga vira "Atendimento com a IA"
 * (mantendo as oportunidades dela) e as outras duas nascem logo depois.
 * Idempotente. Devolve se mudou alguma coisa.
 */
export async function ensureAttendanceColumns(tenantId: string): Promise<boolean> {
  return prisma.$transaction(async (db) => {
    const pipeline = await db.pipeline.findUnique({
      where: { tenantId_key: { tenantId, key: "first_visit" } },
      select: { id: true, stages: { where: { tenantId }, select: { id: true, systemKey: true, name: true, position: true }, orderBy: { position: "asc" } } },
    });
    if (!pipeline) return false;
    const has = (key: string) => pipeline.stages.some((stage) => stage.systemKey === key);
    let changed = false;
    const old = pipeline.stages.find((stage) => stage.systemKey === "talking");
    if (old) {
      await db.pipelineStage.update({
        where: { id: old.id, tenantId },
        data: { systemKey: "with_ai", ...(old.name === "Em conversa" ? { name: "Atendimento com a IA" } : {}) },
      });
      changed = true;
    }
    const anchor = old ?? pipeline.stages.find((stage) => stage.systemKey === "with_ai");
    const missing = [
      ...(has("waiting_team") ? [] : [{ systemKey: "waiting_team", name: "Aguardando a equipe", color: "#F59E0B" }]),
      ...(has("with_team") ? [] : [{ systemKey: "with_team", name: "Atendimento com a equipe", color: "#2563EB" }]),
    ];
    if (anchor && missing.length) {
      await db.pipelineStage.updateMany({ where: { tenantId, pipelineId: pipeline.id, position: { gt: anchor.position } }, data: { position: { increment: missing.length } } });
      await db.pipelineStage.createMany({
        data: missing.map((stage, index) => ({ ...stage, tenantId, pipelineId: pipeline.id, outcome: "open" as const, kind: null, position: anchor.position + 1 + index })),
      });
      changed = true;
    }
    return changed;
  }, { isolationLevel: "ReadCommitted" });
}

/**
 * Leva cada oportunidade que está numa coluna de atendimento para a que a
 * conversa pede agora. Só mexe nas três colunas, então o que a equipe já
 * levou adiante fica onde está. Devolve quantas moveu.
 */
export async function alignAttendance(tenantId: string, now = new Date()): Promise<number> {
  const stages = await prisma.pipelineStage.findMany({
    where: { tenantId, archivedAt: null, systemKey: { in: [...ATTENDANCE_COLUMNS] }, pipeline: { key: "first_visit" } },
    select: { id: true, systemKey: true },
  });
  const idOf = new Map(stages.map((stage) => [stage.systemKey, stage.id]));
  if (idOf.size < ATTENDANCE_COLUMNS.length) return 0;
  const rows = await prisma.opportunity.findMany({
    where: { tenantId, stageId: { in: stages.map(({ id }) => id) }, lead: { conversation: { isNot: null } } },
    select: { id: true, stageId: true, lead: { select: { conversation: { select: { needsHuman: true, agentPaused: true, assignedUserId: true, closedAt: true } } } } },
  });
  const moves = new Map<string, string[]>();
  for (const row of rows) {
    const column = attendanceColumn(row.lead.conversation);
    const target = column && idOf.get(column);
    if (target && target !== row.stageId) moves.set(target, [...(moves.get(target) ?? []), row.id]);
  }
  let moved = 0;
  for (const [stageId, ids] of moves) {
    moved += (await prisma.opportunity.updateMany({ where: { tenantId, id: { in: ids } }, data: { stageId, stageChangedAt: now } })).count;
  }
  return moved;
}

export { isAttendanceColumn };

let lastScan = 0;
/** Varredura do worker (a cada 5 min): mantém as colunas de atendimento certas nas contas com funis. */
export async function scanAttendanceColumns(now = new Date()): Promise<{ tenants: number; moved: number }> {
  if (+now - lastScan < 300_000) return { tenants: 0, moved: 0 };
  lastScan = +now;
  const tenants = await prisma.tenant.findMany({ where: { status: "active", crmEnabled: true, funnelBoardEnabledAt: { not: null } }, select: { id: true } });
  let moved = 0;
  for (const { id } of tenants) {
    try {
      await ensureAttendanceColumns(id);
      moved += await alignAttendance(id, now);
    } catch { logProtectedFailure("[funis] colunas de atendimento não alinhadas"); }
  }
  return { tenants: tenants.length, moved };
}
