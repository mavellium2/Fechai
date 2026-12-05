import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { completeness, type Completeness } from "./completeness";

/** Quem chama já conferiu `requireSuperadmin`. */

export type ClientSummary = { completeness: Completeness };

/** Perfil preenchido, para a lista e a ficha. */
export async function loadClientSummaries(tenantIds: string[]): Promise<Map<string, ClientSummary>> {
  const tenants = await systemScope("admin: resumo dos clientes", () => prisma.tenant.findMany({
    where: { id: { in: tenantIds } },
    select: {
      id: true, zipCode: true, street: true, addressNumber: true, complement: true, neighborhood: true, city: true, state: true,
      profile: true,
      _count: { select: { users: true, clientPeople: true } },
      clientPeople: { where: { contactRank: { not: null } }, select: { id: true }, take: 1 },
      media: { where: { kind: "logo" }, select: { id: true }, take: 1 },
      suppliers: { select: { service: true } },
    },
  }));
  return new Map(tenants.map((tenant) => [tenant.id, {
    completeness: completeness({
      address: tenant, profile: tenant.profile,
      hasPeople: tenant._count.users + tenant._count.clientPeople > 0,
      hasMainContact: tenant.clientPeople.length > 0,
      hasLogo: tenant.media.length > 0,
      services: tenant.suppliers.map((item) => item.service),
    }),
  }]));
}
