import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { completeness, type Completeness } from "./completeness";

/** Quem chama já conferiu `requireSuperadmin`. */

type Actor = { id: string; label: string };

/** Quem pode ser responsável: as pessoas da Mavellium (superadmins ativos). */
export async function listMavelliumPeople() {
  const users = await systemScope("admin: equipe da Mavellium", () =>
    prisma.user.findMany({ where: { role: "SUPERADMIN", active: true }, select: { id: true, name: true, email: true }, orderBy: { email: "asc" } }));
  return users.map((user) => ({ id: user.id, name: user.name?.trim() || user.email }));
}
export type MavelliumPerson = Awaited<ReturnType<typeof listMavelliumPeople>>[number];

export async function saveOwner(input: { tenantId: string; ownerId: string | null; actor: Actor }): Promise<"saved" | "unchanged" | "unknown"> {
  const { tenantId, ownerId, actor } = input;
  const people = await listMavelliumPeople();
  const next = ownerId ? people.find((person) => person.id === ownerId) : null;
  if (ownerId && !next) return "unknown";
  return prisma.$transaction(async (tx) => {
    const profile = await tx.tenantProfile.findUnique({ where: { tenantId }, select: { mavelliumOwnerId: true } });
    const before = profile?.mavelliumOwnerId ?? null;
    if (before === ownerId) return "unchanged" as const;
    await tx.tenantProfile.upsert({ where: { tenantId }, create: { tenantId, mavelliumOwnerId: ownerId }, update: { mavelliumOwnerId: ownerId } });
    await tx.tenantProfileHistory.create({
      data: {
        tenantId, section: "owner", field: "Responsável na Mavellium",
        oldValue: before ? people.find((person) => person.id === before)?.name ?? "outra pessoa" : Prisma.DbNull,
        newValue: next?.name ?? Prisma.DbNull,
        source: "admin", changedById: actor.id, changedByLabel: actor.label,
      },
    });
    return "saved" as const;
  });
}

export type ClientSummary = { completeness: Completeness; ownerName: string | null };

/** Perfil preenchido e responsável, para a lista e a ficha. */
export async function loadClientSummaries(tenantIds: string[]): Promise<Map<string, ClientSummary>> {
  const [people, tenants] = await Promise.all([
    listMavelliumPeople(),
    systemScope("admin: resumo dos clientes", () => prisma.tenant.findMany({
      where: { id: { in: tenantIds } },
      select: {
        id: true, zipCode: true, street: true, addressNumber: true, complement: true, neighborhood: true, city: true, state: true,
        profile: true,
        _count: { select: { users: true, clientPeople: true } },
        clientPeople: { where: { contactRank: { not: null } }, select: { id: true }, take: 1 },
        media: { where: { kind: "logo" }, select: { id: true }, take: 1 },
        suppliers: { select: { service: true } },
      },
    })),
  ]);
  return new Map(tenants.map((tenant) => [tenant.id, {
    completeness: completeness({
      address: tenant, profile: tenant.profile,
      hasPeople: tenant._count.users + tenant._count.clientPeople > 0,
      hasMainContact: tenant.clientPeople.length > 0,
      hasLogo: tenant.media.length > 0,
      services: tenant.suppliers.map((item) => item.service),
    }),
    ownerName: people.find((person) => person.id === tenant.profile?.mavelliumOwnerId)?.name ?? null,
  }]));
}
