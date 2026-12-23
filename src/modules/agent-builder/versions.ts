import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { buildAgentPrompt, type BuildResult } from "./pipeline";
import { findAgent, findVersion, isRecord, latestVersion, type VersionRow } from "./store";
import type { PromptLayers, PromptSource } from "./types";

/** Versões do prompt: voltar atrás, explicar ao dono e remontar quando algo mudou. Nunca lança. */

export type RollbackResult = { ok: true; version: number; restoredFrom: number } | { ok: false; error: "not_found" | "failed" };

/**
 * Restaura uma versão: ela vira a versão vigente (uma cópia com número novo, o
 * histórico só cresce) e o `Agent.systemPrompt` volta a ser o texto dela.
 */
export async function rollbackPromptVersion(tenantId: string, agentId: string, version: number): Promise<RollbackResult> {
  try {
    if (!(await findAgent(tenantId, agentId))) return { ok: false, error: "not_found" };
    const target = await findVersion(tenantId, agentId, version);
    if (!target) return { ok: false, error: "not_found" };
    const created = await prisma.$transaction(async (tx) => {
      const latest = await tx.agentPromptVersion.findFirst({ where: { tenantId, agentId }, orderBy: { version: "desc" }, select: { version: true } });
      const next = (latest?.version ?? 0) + 1;
      const review = { ...(isRecord(target.review) ? target.review : {}), restoredFrom: version, needsRebuild: false };
      await tx.agentPromptVersion.create({
        data: {
          tenantId, agentId, version: next, layers: target.layers as Prisma.InputJsonValue, prompt: target.prompt,
          review: review as Prisma.InputJsonValue, source: target.source,
        },
      });
      const updated = await tx.agent.updateMany({ where: { id: agentId, tenantId }, data: { systemPrompt: target.prompt } });
      if (updated.count === 0) throw new Error("agent_not_found");
      return next;
    });
    return { ok: true, version: created, restoredFrom: version };
  } catch {
    logProtectedFailure("[agent-builder] voltar à versão anterior falhou");
    return { ok: false, error: "failed" };
  }
}

export type Explanation =
  | {
      ok: true;
      version: number;
      source: PromptSource;
      /** Resumo em linguagem comum, para "Como este agente pensa". */
      resumo_para_o_dono: string;
      /** Texto completo, somente leitura (botão "Ver instruções completas"). Não inclui os fatos, que o motor insere a cada turno. */
      instrucoes: string;
      needsRebuild: boolean;
      /** A base do nicho ainda não foi revisada por um profissional. */
      nicheNeedsReview: boolean;
      createdAt: string;
    }
  | { ok: false; error: "not_found" | "not_built" | "failed" };

function sourceOf(row: VersionRow): PromptSource {
  return row.source === "construtora" ? "construtora" : "padrao";
}

/** Resumo e texto completo da versão vigente. Os alertas da construtora não saem daqui: são da Mavellium. */
export async function explainAgent(tenantId: string, agentId: string): Promise<Explanation> {
  try {
    if (!(await findAgent(tenantId, agentId))) return { ok: false, error: "not_found" };
    const row = await latestVersion(tenantId, agentId);
    if (!row) return { ok: false, error: "not_built" };
    const layers = (isRecord(row.layers) ? row.layers : {}) as Partial<PromptLayers>;
    const review = isRecord(row.review) ? row.review : {};
    return {
      ok: true,
      version: row.version,
      source: sourceOf(row),
      resumo_para_o_dono: typeof layers.resumo === "string" ? layers.resumo : "",
      instrucoes: row.prompt,
      needsRebuild: review.needsRebuild === true,
      nicheNeedsReview: review.nicheNeedsReview === true,
      createdAt: row.createdAt.toISOString(),
    };
  } catch {
    return { ok: false, error: "failed" };
  }
}

/** Remonta o prompt se a versão vigente está marcada `needsRebuild` (a persona mudou depois da construção). */
export async function rebuildIfNeeded(tenantId: string, agentId: string): Promise<BuildResult | null> {
  try {
    const row = await latestVersion(tenantId, agentId);
    if (!row || !isRecord(row.review) || row.review.needsRebuild !== true) return null;
    return await buildAgentPrompt(tenantId, agentId);
  } catch {
    return null;
  }
}
