import { prisma } from "@/lib/prisma";
import { usageByTenant, usageCountedFrom } from "@/modules/ai/tenant-usage";
import { priceOn } from "@/modules/billing/price";
import { todayInBrazil } from "@/modules/client-profile/profile-view";

/** Quanto a IA custou com cada cliente em 30 dias e quanto ele paga. Quem chama já conferiu `requireSuperadmin`. */
export async function loadAiCosts(now = new Date()) {
  const [usage, countedFrom] = await Promise.all([usageByTenant(now), usageCountedFrom(now)]);
  const rows = await prisma.tenant.findMany({
    where: { id: { in: usage.map((row) => row.tenantId) } },
    select: {
      id: true, name: true, planKey: true, priceCentsOverride: true,
      prices: { select: { priceCents: true, startsOn: true } },
      profile: { select: { tradeName: true } },
    },
  });
  const tenants = new Map(rows.map((tenant) => [tenant.id, tenant]));
  const today = todayInBrazil(now);
  const clients = usage.flatMap(({ tenantId, ...spent }) => {
    const tenant = tenants.get(tenantId);
    return tenant ? [{ id: tenantId, name: tenant.profile?.tradeName ?? tenant.name, priceCents: priceOn(tenant, today).priceCents, ...spent }] : [];
  });
  return { clients, countedFrom };
}
export type AiCosts = Awaited<ReturnType<typeof loadAiCosts>>;
