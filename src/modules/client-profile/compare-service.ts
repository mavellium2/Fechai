import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { priceOn } from "@/modules/billing/price";
import { factsOf } from "./compare";
import { parseContext } from "./context";
import { todayInBrazil } from "./profile-view";

/** Todos os clientes lado a lado. Quem chama já conferiu `requireSuperadmin`. */
export async function loadComparison() {
  const tenants = await systemScope("admin: comparar clientes", () => prisma.tenant.findMany({
    // A conta da própria Mavellium não é cliente.
    where: { users: { none: { role: "SUPERADMIN" } } },
    orderBy: { name: "asc" },
    select: {
      id: true, name: true, state: true, city: true, planKey: true, status: true, priceCentsOverride: true,
      prices: { select: { priceCents: true, startsOn: true } },
      profile: true,
      suppliers: { select: { service: true, endedOn: true, endReason: true, company: { select: { name: true } } } },
    },
  }));
  const today = todayInBrazil();
  return tenants.map((tenant) => {
    const context = parseContext(tenant.profile?.context);
    return {
      id: tenant.id,
      name: tenant.profile?.tradeName ?? tenant.name,
      suspended: tenant.status === "suspended",
      priceCents: priceOn(tenant, today).priceCents,
      fit: context.idealFit ?? null,
      reasonNotes: context.buyReasonNotes ?? null,
      blockerNotes: context.buyBlockerNotes ?? null,
      departures: tenant.suppliers.flatMap((row) => (row.endReason && row.company ? [{ company: row.company.name, service: row.service, reason: row.endReason }] : [])),
      facts: factsOf({ state: tenant.state, city: tenant.city, profile: tenant.profile, suppliers: tenant.suppliers }),
    };
  });
}
export type ComparedClient = Awaited<ReturnType<typeof loadComparison>>[number];
