"use server";

import { z } from "zod";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { grantSuperadmin, planPromotion, revokeSuperadmin, type Promotion } from "@/modules/admin/superadmin";
import { requireSuperadmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { BCRYPT_COST } from "@/lib/password";
import { strongPassword } from "@/lib/password-schema";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit/log";
import { teamLimitProblem } from "@/modules/billing/team-limits";
import { CREATE_MEMBER_PROBLEM_MESSAGES, createMember } from "@/modules/team/create";

const schema = z.object({
  tenantId: z.string().min(1, "Escolha o cliente."),
  /** Pessoa da ficha que está ganhando o login. */
  personId: z.string().nullable(),
  name: z.string().trim().min(2, "Informe o nome da pessoa.").max(120, "O nome passa de 120 caracteres."),
  email: z.string().trim().toLowerCase().email("E-mail inválido."),
  teamRole: z.enum(["OWNER", "ADMIN", "AGENT", "VIEWER"]),
  password: strongPassword(),
});
export type NewUserInput = z.input<typeof schema>;

/** A Mavellium cria o login de alguém na conta de um cliente, sem "Ver como". */
export async function createClientUserAction(input: NewUserInput): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperadmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const { tenantId, personId, name, email, teamRole, password } = parsed.data;
  if (!(await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } }))) return { ok: false, error: "Cliente não encontrado." };
  if (personId && !(await prisma.clientPerson.findFirst({ where: { id: personId, tenantId, userId: null }, select: { id: true } }))) {
    return { ok: false, error: "Essa pessoa não está na equipe ou já tem login." };
  }
  const limit = await teamLimitProblem(tenantId, "users");
  // A mensagem do painel manda falar com o suporte; aqui o suporte é quem está lendo.
  if (limit) return { ok: false, error: "O limite de pessoas desta conta foi atingido. Ajuste na ficha do cliente, em Plano e limites." };

  const created = await createMember({ tenantId, email, name, teamRole, passwordHash: await bcrypt.hash(password, BCRYPT_COST) });
  if (!created.ok) return { ok: false, error: CREATE_MEMBER_PROBLEM_MESSAGES[created.problem] };
  // O vínculo evita a pessoa aparecer duas vezes, mesmo que o e-mail seja outro.
  if (personId) await prisma.clientPerson.updateMany({ where: { id: personId, tenantId, userId: null }, data: { userId: created.userId, name, email: created.email } });

  // A senha nunca vai para a trilha.
  await recordAudit({ event: "team.member_added", tenantId, target: { type: "User", id: created.userId, label: created.email }, after: { cargo: TEAM_ROLE_LABELS[teamRole] } });
  // Sem `revalidatePath`: a tela se atualiza ao fechar o diálogo. Antes disso, a
  // linha "Sem login" sumiria e levaria junto a senha, que só aparece uma vez.
  return { ok: true };
}

/** O que vai acontecer, para mostrar antes de confirmar. */
export async function previewSuperadminAction(userId: string): Promise<Promotion> {
  const session = await requireSuperadmin();
  if (typeof userId !== "string" || !userId) return { ok: false, error: "Dados inválidos." };
  return planPromotion(userId, session.user.tenantId);
}

export async function setSuperadminAction(userId: string, grant: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireSuperadmin();
  if (typeof userId !== "string" || !userId || typeof grant !== "boolean") return { ok: false, error: "Dados inválidos." };
  const result = grant ? await grantSuperadmin(userId, session.user.tenantId) : await revokeSuperadmin(userId, session.user.id);
  if (!result.ok) return { ok: false, error: result.error };
  await recordAudit({
    event: grant ? "admin.superadmin_granted" : "admin.superadmin_revoked",
    tenantId: result.tenantId,
    target: { type: "User", id: userId, label: result.email },
    meta: grant && "move" in result && result.move ? { contaAnterior: result.tenantName } : undefined,
  });
  revalidatePath("/admin/usuarios");
  revalidatePath("/admin/clientes", "layout");
  return { ok: true };
}
