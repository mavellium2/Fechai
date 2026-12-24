import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { last30Days } from "./usage";

/**
 * Gasto de IA por cliente nos últimos 30 dias, a mesma janela da aba Uso de
 * /admin/configuracoes/modelos-de-ia. Quem chama já conferiu `requireSuperadmin`.
 *
 * Só conta o que passa por `recordUsage`, que são as respostas de texto. Voz,
 * transcrição de áudio e vetores da base de conhecimento não são medidos, nem no
 * total da plataforma.
 */

export type TenantUsage = {
  tokens: number;
  /** Em milionésimos de dólar. Nulo quando nenhum token tem preço conhecido. */
  costMicros: number | null;
};

const SUMS = { totalTokens: true, costMicros: true, costedTokens: true } as const;

function usageFrom(sum: Record<keyof typeof SUMS, number | null>): TenantUsage {
  const tokens = sum.totalTokens ?? 0;
  return { tokens, costMicros: tokens > 0 && !sum.costedTokens ? null : (sum.costMicros ?? 0) };
}

export async function usageOfTenant(tenantId: string, now = new Date()): Promise<TenantUsage> {
  const { _sum } = await prisma.aiTenantUsageDaily.aggregate({ where: { tenantId, day: { gte: last30Days(now) } }, _sum: SUMS });
  return usageFrom(_sum);
}

/** Do maior gasto para o menor. Quem não usou a IA na janela fica de fora. */
export async function usageByTenant(now = new Date()): Promise<(TenantUsage & { tenantId: string })[]> {
  const rows = await systemScope("admin: gasto de IA por cliente", () => prisma.aiTenantUsageDaily.groupBy({
    by: ["tenantId"], where: { day: { gte: last30Days(now) } }, _sum: SUMS,
  }));
  return rows
    .map((row) => ({ tenantId: row.tenantId, ...usageFrom(row._sum) }))
    .sort((a, b) => (b.costMicros ?? -1) - (a.costMicros ?? -1) || b.tokens - a.tokens);
}

/** Dia ("AAAA-MM-DD") em que a separação por cliente começou, só enquanto ela não cobre os 30 dias. */
export async function usageCountedFrom(now = new Date()): Promise<string | null> {
  const { _min } = await systemScope("admin: início do gasto de IA por cliente", () => prisma.aiTenantUsageDaily.aggregate({ _min: { day: true } }));
  return _min.day && _min.day > last30Days(now) ? _min.day.toISOString().slice(0, 10) : null;
}
