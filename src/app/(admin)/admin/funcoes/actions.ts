"use server";

import { revalidatePath } from "next/cache";
import { requireSuperadmin } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import { roleName, roleSchema, type JobRole, type RoleInput } from "@/modules/client-profile/roles";
import { createRole, deleteRole, updateRole } from "@/modules/client-profile/roles-service";

type Failure = { ok: false; error: string };

async function changed(id: string, label: string, acao: string) {
  await recordAudit({ event: "admin.job_role_changed", target: { type: "JobRole", id, label }, meta: { acao } });
  revalidatePath("/admin/funcoes");
}

/** Usada pelo menu Funções e pelo seletor de funções de uma pessoa. */
export async function createRoleAction(input: string | RoleInput): Promise<{ ok: true; role: JobRole; info?: string } | Failure> {
  await requireSuperadmin();
  const parsed = roleSchema.safeParse(typeof input === "string" ? { name: input, prefix: "", prefixFeminine: "" } : input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const { role, created } = await createRole(parsed.data);
  if (!created) return { ok: true, role, info: "Essa função já existia." };
  await changed(role.id, role.name, "criada");
  return { ok: true, role };
}

export async function updateRoleAction(id: string, input: RoleInput): Promise<{ ok: true } | Failure> {
  await requireSuperadmin();
  const parsed = roleSchema.safeParse(input);
  if (typeof id !== "string" || !id || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  const result = await updateRole(id, parsed.data);
  if (!result.ok) return { ok: false, error: result.problem === "name_taken" ? "Já existe uma função com esse nome." : "Função não encontrada." };
  await changed(id, parsed.data.name, "alterada");
  return { ok: true };
}

export async function deleteRoleAction(id: string): Promise<{ ok: true } | Failure> {
  await requireSuperadmin();
  if (!roleName.safeParse(id).success) return { ok: false, error: "Dados inválidos." };
  const result = await deleteRole(id);
  if (!result.ok) return { ok: false, error: `Em uso por ${result.used} ${result.used === 1 ? "pessoa" : "pessoas"}: tire a função delas antes.` };
  await changed(id, result.name, "excluída");
  return { ok: true };
}
