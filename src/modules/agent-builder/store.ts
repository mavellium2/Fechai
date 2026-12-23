import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { PromptLayers, PromptSource } from "./types";

/** Persistência das versões. Toda consulta filtra por tenantId. */
export type VersionRow = {
  id: string;
  version: number;
  layers: unknown;
  prompt: string;
  review: unknown;
  source: string;
  createdAt: Date;
};

export type NewVersion = {
  layers: PromptLayers;
  prompt: string;
  review: Record<string, unknown>;
  source: PromptSource;
  /** Texto do prompt que o agente tinha antes da primeira construção (guardado em `review`). */
  previousSystemPrompt?: string;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function findAgent(tenantId: string, agentId: string) {
  return prisma.agent.findFirst({ where: { id: agentId, tenantId }, select: { id: true, name: true, systemPrompt: true, personaDraft: true } });
}

export async function latestVersion(tenantId: string, agentId: string): Promise<VersionRow | null> {
  return prisma.agentPromptVersion.findFirst({ where: { tenantId, agentId }, orderBy: { version: "desc" } });
}

export async function findVersion(tenantId: string, agentId: string, version: number): Promise<VersionRow | null> {
  return prisma.agentPromptVersion.findFirst({ where: { tenantId, agentId, version } });
}

/**
 * Grava a versão seguinte e o `Agent.systemPrompt` na mesma transação. A versão
 * anterior continua na tabela (voltar atrás). Uma colisão de número (duas
 * montagens ao mesmo tempo) tenta de novo uma vez.
 */
export async function saveVersion(tenantId: string, agentId: string, next: NewVersion): Promise<number> {
  const attempt = () =>
    prisma.$transaction(async (tx) => {
      const latest = await tx.agentPromptVersion.findFirst({ where: { tenantId, agentId }, orderBy: { version: "desc" }, select: { version: true } });
      const version = (latest?.version ?? 0) + 1;
      const review = latest || !next.previousSystemPrompt ? next.review : { ...next.review, previousSystemPrompt: next.previousSystemPrompt };
      await tx.agentPromptVersion.create({
        data: { tenantId, agentId, version, layers: next.layers as unknown as Prisma.InputJsonValue, prompt: next.prompt, review: review as Prisma.InputJsonValue, source: next.source },
      });
      const updated = await tx.agent.updateMany({ where: { id: agentId, tenantId }, data: { systemPrompt: next.prompt } });
      if (updated.count === 0) throw new Error("agent_not_found");
      return version;
    });
  try {
    return await attempt();
  } catch {
    return attempt();
  }
}
