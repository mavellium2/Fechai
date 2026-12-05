"use server";

import { revalidatePath } from "next/cache";
import { requireSuperadmin } from "@/lib/session";
import { companySchema, type CompanyInput } from "@/modules/client-profile/suppliers";
import { deleteCompany, saveCompany } from "@/modules/client-profile/suppliers-service";

type Result = { ok: true } | { ok: false; error: string };

function done(): Result {
  revalidatePath("/admin/empresas");
  revalidatePath("/admin/clientes", "layout");
  return { ok: true };
}

export async function saveCompanyAction(id: string | null, input: CompanyInput): Promise<Result> {
  await requireSuperadmin();
  const parsed = companySchema.safeParse(input);
  if ((id !== null && typeof id !== "string") || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  const outcome = await saveCompany(id, parsed.data);
  if (outcome === "name_taken") return { ok: false, error: "Já existe uma empresa com esse nome." };
  if (outcome === "not_found") return { ok: false, error: "Empresa não encontrada." };
  return done();
}

export async function deleteCompanyAction(id: string): Promise<Result> {
  await requireSuperadmin();
  if (typeof id !== "string" || !id || !(await deleteCompany(id))) return { ok: false, error: "Empresa com cliente vinculado não pode ser excluída." };
  return done();
}
