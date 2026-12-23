// Leitura de "Como este agente pensa". Escopo por conta; o prompt só sai daqui para quem tem `agentes:configurar`.
import { prisma } from "@/lib/prisma";
import { explainAgent } from "@/modules/agent-builder";
import { summaryLines, versionLabel, type ThinkVersion, type Thinking } from "./think";

export async function loadThinking(tenantId: string, agentId: string): Promise<Thinking> {
  const explained = await explainAgent(tenantId, agentId);
  if (!explained.ok) return { ok: false, reason: explained.error === "not_built" ? "not_built" : "unavailable" };
  const rows = await prisma.agentPromptVersion.findMany({
    where: { tenantId, agentId },
    orderBy: { version: "desc" },
    select: { version: true, source: true, createdAt: true },
    take: 30,
  });
  const versions: ThinkVersion[] = rows.map((row) => {
    const source = row.source === "construtora" ? "construtora" : "padrao";
    return { version: row.version, label: versionLabel(row.version, source), createdAt: row.createdAt.toISOString(), current: row.version === explained.version, source };
  });
  return { ok: true, summary: summaryLines(explained.resumo_para_o_dono), fullText: explained.instrucoes, needsRebuild: explained.needsRebuild, versions };
}
