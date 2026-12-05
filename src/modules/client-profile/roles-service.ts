import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { DEFAULT_ROLE_NAMES, roleKey, type JobRole } from "./roles";

/** Funções valem para o sistema todo. Quem chama já conferiu `requireSuperadmin`. */

const SELECT = { id: true, name: true, prefix: true, prefixFeminine: true } as const;

export async function listRoles(): Promise<JobRole[]> {
  if (!(await prisma.jobRole.count())) {
    await prisma.jobRole.createMany({ data: DEFAULT_ROLE_NAMES.map((name) => ({ name, key: roleKey(name) })), skipDuplicates: true });
  }
  const roles = await prisma.jobRole.findMany({ select: SELECT });
  return roles.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/** Quantas pessoas, somando todos os clientes, têm cada função. */
export async function roleUsage(): Promise<Map<string, number>> {
  const rows = await systemScope("admin: uso das funções em todos os clientes", () =>
    prisma.clientPerson.findMany({ select: { jobRoleIds: true } }));
  const usage = new Map<string, number>();
  for (const row of rows) for (const id of row.jobRoleIds) usage.set(id, (usage.get(id) ?? 0) + 1);
  return usage;
}

/** Cria a função; se já existe uma com o mesmo nome, devolve a existente. */
export async function createRole(input: { name: string; prefix?: string | null; prefixFeminine?: string | null }) {
  const key = roleKey(input.name);
  const existing = await prisma.jobRole.findUnique({ where: { key }, select: SELECT });
  if (existing) return { role: existing, created: false };
  const role = await prisma.jobRole.upsert({ where: { key }, update: {}, create: { ...input, key }, select: SELECT });
  return { role, created: true };
}

export async function updateRole(id: string, data: { name: string; prefix: string | null; prefixFeminine: string | null }) {
  try {
    const changed = await prisma.jobRole.updateMany({ where: { id }, data: { ...data, key: roleKey(data.name) } });
    return changed.count ? { ok: true as const } : { ok: false as const, problem: "not_found" as const };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false as const, problem: "name_taken" as const };
    throw error;
  }
}

/** Função em uso não sai: primeiro se tira das pessoas. */
export async function deleteRole(id: string) {
  const used = (await roleUsage()).get(id) ?? 0;
  if (used) return { ok: false as const, used };
  const role = await prisma.jobRole.findUnique({ where: { id }, select: { name: true } });
  await prisma.jobRole.deleteMany({ where: { id } });
  return { ok: true as const, name: role?.name ?? id };
}
