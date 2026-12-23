/**
 * Rascunhos: agentes que começaram o Fluxo B e ainda não foram ativados.
 * Regra: não arquivado, desligado e com ficha (`brief`) sem `completedAt`.
 * A ativação grava `completedAt`, então um agente que o dono desligou depois
 * de ativar não volta para a lista de rascunhos.
 */
import { prisma } from "@/lib/prisma";
import type { AgentBrief, QuestionCode } from "@/modules/agent-brief/types";

export type DraftAgent = { id: string; name: string; lastCode: QuestionCode | null; startedAt: string | null };

type Row = { id: string; name: string; enabled: boolean; archived: boolean; brief: unknown };

function briefOf(value: unknown): Partial<AgentBrief> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Partial<AgentBrief>) : null;
}

/** Função pura: esta linha é um rascunho? */
export function isDraft(row: Pick<Row, "enabled" | "archived" | "brief">): boolean {
  const brief = briefOf(row.brief);
  return !row.archived && !row.enabled && Boolean(brief) && !brief?.completedAt;
}

/** Rascunhos da conta, do mais antigo ao mais novo. Escopo por conta. */
export async function listDrafts(tenantId: string): Promise<DraftAgent[]> {
  const rows: Row[] = await prisma.agent.findMany({
    where: { tenantId, archived: false, enabled: false },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, enabled: true, archived: true, brief: true },
  });
  return rows.filter(isDraft).map((row) => {
    const brief = briefOf(row.brief);
    return { id: row.id, name: row.name, lastCode: brief?.lastCode ?? null, startedAt: brief?.startedAt ?? null };
  });
}

/** Quantos agentes estão ativados e quantos são rascunho, para escolher a entrada. */
export async function countForEntry(tenantId: string): Promise<{ activated: number; drafts: number }> {
  const [activated, drafts] = await Promise.all([
    prisma.agent.count({ where: { tenantId, archived: false, enabled: true } }),
    listDrafts(tenantId),
  ]);
  return { activated, drafts: drafts.length };
}
