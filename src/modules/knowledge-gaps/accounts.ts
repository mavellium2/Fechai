import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { maskText } from "./mask";
import { parseGapSettings, type GapResponders } from "./settings";

/** Pergunta aberta na lista da Mavellium. O texto já vem mascarado. */
export type GapPreview = { id: string; question: string; agentName: string | null; askedCount: number; firstAskedAt: Date; hasDraft: boolean };
export type GapAccount = { id: string; name: string; responders: GapResponders; open: number; oldestAskedAt: Date | null; questions: GapPreview[] };

export const PREVIEWS_PER_ACCOUNT = 5;

/**
 * Contas ativas com a fila de cada uma, para a tela da Mavellium: o total e as
 * perguntas mais repetidas, na ordem de `listGaps`. A máscara usa todos os
 * contatos do assunto, como lá. Quem chama garante o superadmin.
 */
export async function listGapAccounts(): Promise<GapAccount[]> {
  const [tenants, queues] = await systemScope("admin: perguntas abertas por conta", () => Promise.all([
    prisma.tenant.findMany({
      where: { status: "active" },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, knowledgeGapSettings: { select: { responders: true } },
        knowledgeGaps: {
          where: { status: "open" }, orderBy: [{ askedCount: "desc" }, { lastAskedAt: "desc" }], take: PREVIEWS_PER_ACCOUNT,
          select: {
            id: true, question: true, askedCount: true, firstAskedAt: true, draftAnswer: true, agent: { select: { name: true } },
            occurrences: { select: { conversation: { select: { lead: { select: { name: true, phone: true } } } } } },
          },
        },
      },
    }),
    prisma.knowledgeGap.groupBy({ by: ["tenantId"], where: { status: "open" }, _count: { _all: true }, _min: { firstAskedAt: true } }),
  ]));
  const byTenant = new Map(queues.map((queue) => [queue.tenantId, queue]));
  return tenants.map((tenant) => {
    const queue = byTenant.get(tenant.id);
    return {
      id: tenant.id, name: tenant.name, responders: parseGapSettings(tenant.knowledgeGapSettings).responders,
      open: queue?._count._all ?? 0, oldestAskedAt: queue?._min.firstAskedAt ?? null,
      questions: tenant.knowledgeGaps.map((gap) => {
        const leads = gap.occurrences.map((occurrence) => occurrence.conversation.lead);
        return {
          id: gap.id, question: maskText(gap.question, { names: leads.map((lead) => lead.name), phones: leads.map((lead) => lead.phone) }),
          agentName: gap.agent?.name ?? null, askedCount: gap.askedCount, firstAskedAt: gap.firstAskedAt, hasDraft: Boolean(gap.draftAnswer),
        };
      }),
    };
  });
}

/** Uma conta ativa, para abrir a fila dela. `null` se não existe ou não está ativa. */
export async function findGapAccount(tenantId: string): Promise<Pick<GapAccount, "id" | "name" | "responders"> | null> {
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, status: "active" }, select: { id: true, name: true, knowledgeGapSettings: { select: { responders: true } } } });
  return tenant && { id: tenant.id, name: tenant.name, responders: parseGapSettings(tenant.knowledgeGapSettings).responders };
}
