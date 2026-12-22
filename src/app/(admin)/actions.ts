"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { PlanKey } from "@prisma/client";
import type { ActionResult } from "@/components/ui/toast/types";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { requireSuperadmin } from "@/lib/session";
import {
  setTenantStatus,
  adminSetPlan,
  adminSetUsageLimit,
  adminSetTeamLimits,
  adminSetTrialEndsAt,
  adminCreateAccount,
  adminSetUserPassword,
  deleteTenant,
} from "@/modules/admin/service";
import { strongPassword } from "@/lib/password-schema";
import { recordAudit, recordChange } from "@/modules/audit/log";
import { buildAgentPackage, createAgentFromPackage } from "@/modules/agent-engine/transfer";

export type AdminAgentCopyResult = {
  ok: boolean;
  error?: string;
  info?: string;
  agentId?: string;
  warnings?: string[];
};

/** Replica um agente de qualquer empresa para outra, sempre desligado. */
export async function adminReplicateAgent(input: {
  sourceAgentId: string;
  destinationTenantId: string;
  name?: string;
}): Promise<AdminAgentCopyResult> {
  await requireSuperadmin();
  const parsed = z
    .object({
      sourceAgentId: z.string().min(1),
      destinationTenantId: z.string().min(1),
      name: z.string().trim().max(60).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Escolha o agente e a empresa de destino." };

  const portable = await buildAgentPackage(parsed.data.sourceAgentId);
  if (!portable) return { ok: false, error: "Agente de origem não encontrado." };

  const result = await createAgentFromPackage({
    tenantId: parsed.data.destinationTenantId,
    package: portable,
    name: parsed.data.name,
  });
  if (!result.ok) return result;

  await recordAudit({
    event: "admin.agent_replicated",
    tenantId: parsed.data.destinationTenantId,
    target: { type: "Agent", id: result.agentId, label: result.name },
    after: {
      name: result.name,
      sourceAgentId: parsed.data.sourceAgentId,
      sourceTenant: portable.source?.tenantName,
    },
    meta: { warnings: result.warnings },
  });

  revalidatePath("/admin/agentes");
  revalidatePath("/admin/configuracoes/historico");
  return {
    ok: true,
    agentId: result.agentId,
    warnings: result.warnings,
    info: result.warnings.length
      ? `Cópia criada, desligada para revisão. ${result.warnings.join(" ")}`
      : "Cópia criada, desligada para revisão.",
  };
}

export async function suspendTenant(tenantId: string, suspend: boolean) {
  await requireSuperadmin();

  // Lê antes de escrever: o log guarda o estado anterior, e é ele que o botão
  // "desfazer" da trilha regrava. Sem esta leitura o evento saberia dizer o
  // que aconteceu, mas não teria como voltar atrás.
  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, status: true },
  });
  if (!before) return;

  const status = suspend ? "suspended" : "active";
  await setTenantStatus(tenantId, status);

  await recordChange({
    event: suspend ? "admin.tenant_suspended" : "admin.tenant_reactivated",
    target: { type: "Tenant", id: tenantId, label: before.name },
    before: { status: before.status },
    after: { status },
    tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
}

export type DeleteTenantResult = { ok: boolean; error?: string };

/**
 * Exclui uma conta DEFINITIVAMENTE. Sem desfazer.
 *
 * Exige a conta já **suspensa**. Não é burocracia: suspender é o passo
 * reversível que dá tempo de perceber o engano, e obrigá-lo antes torna
 * impossível apagar a conta errada num clique só — a lista tem contas de nomes
 * parecidos e a linha de cima já é destrutiva. Quem confirma a exclusão já viu
 * a conta parada e sabe qual é.
 *
 * **Conta de admin também pode ser excluída**, desde que suspensa e desde que
 * não seja a última. Antes eram todas recusadas em bloco, o que resolvia o
 * risco real (trancar todo mundo para fora do /admin) do jeito mais grosso
 * possível: um admin desligado ficava para sempre na lista, suspenso e
 * inapagável, e limpá-lo exigia ir ao banco à mão — justamente a saída que
 * não deixa rastro nenhum. A checagem certa não é "é admin?", é "sobra algum
 * admin depois?", e é essa que ficou.
 *
 * As checagens moram aqui, no servidor, e não só no botão: esconder a ação da
 * tela não é autorização, e a action é chamável direto.
 */
export async function deleteTenantAccount(tenantId: string): Promise<DeleteTenantResult> {
  const session = await requireSuperadmin();

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      status: true,
      planKey: true,
      createdAt: true,
      users: { select: { id: true, email: true, role: true } },
      _count: { select: { users: true, leads: true, conversations: true } },
    },
  });
  if (!tenant) return { ok: false, error: "Cliente não encontrado." };

  // A própria conta do admin logado — apagá-la derrubaria quem está apagando.
  if (tenantId === session.user.tenantId) {
    return { ok: false, error: "Não é possível excluir o seu próprio cliente." };
  }
  if (tenant.status !== "suspended") {
    return { ok: false, error: "Suspenda o cliente antes de excluí-lo." };
  }

  const admins = tenant.users.filter((u) => u.role === "SUPERADMIN");
  if (admins.length > 0) {
    // Sobrar zero admin tranca todo mundo para fora do /admin, sem caminho de
    // volta pela interface — só rodando `npm run db:admin` no servidor. A
    // contagem é feita agora, não confiada à tela: entre carregar a lista e
    // clicar em excluir, outro admin pode ter sido removido.
    const remaining = await prisma.user.count({
      where: { role: "SUPERADMIN", tenantId: { not: tenantId } },
    });
    if (remaining === 0) {
      return {
        ok: false,
        error: "Esta é a última conta de admin — excluí-la deixaria a plataforma sem acesso.",
      };
    }
  }

  // O log da exclusão é gravado ANTES do delete, com a conta ainda em mãos: é
  // a última chance de ler quem ela era. `tenantId` na linha vira null pelo
  // `SetNull` do schema, mas `tenantName` e o snapshot permanecem — o evento
  // mais grave da trilha não pode sumir junto com o que ele registra.
  await recordAudit({
    event: "admin.tenant_deleted",
    target: { type: "Tenant", id: tenantId, label: tenant.name },
    before: {
      name: tenant.name,
      planKey: tenant.planKey,
      status: tenant.status,
      createdAt: tenant.createdAt,
      usuarios: tenant.users.map((u) => ({ email: u.email, role: u.role })),
    },
    after: null,
    meta: {
      eraContaAdmin: admins.length > 0,
      usuarios: tenant._count.users,
      leads: tenant._count.leads,
      conversas: tenant._count.conversations,
    },
    tenantId,
  });

  await deleteTenant(tenantId);
  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
  // A exclusão parte da ficha, que deixou de existir.
  redirect("/admin/clientes");
}

export async function changePlan(tenantId: string, planKey: PlanKey) {
  await requireSuperadmin();

  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, planKey: true },
  });
  if (!before) return;

  await adminSetPlan(tenantId, planKey);

  await recordChange({
    event: "admin.plan_changed",
    target: { type: "Tenant", id: tenantId, label: before.name },
    before: { planKey: before.planKey },
    after: { planKey },
    tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
}

/** Altera a cota de mensagens/mês da conta (null = volta ao padrão do plano). */
export async function setTenantUsageLimit(tenantId: string, limit: number | null) {
  await requireSuperadmin();

  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, messageLimitOverride: true },
  });
  if (!before) return;

  await adminSetUsageLimit(tenantId, limit);

  await recordChange({
    event: "admin.usage_limit_changed",
    target: { type: "Tenant", id: tenantId, label: before.name },
    before: { messageLimitOverride: before.messageLimitOverride },
    after: { messageLimitOverride: limit },
    tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
}

const teamLimitValue = z.number().int().min(1).max(1000).nullable();

const teamLimitsSchema = z.object({
  userLimitOverride: teamLimitValue,
  unitLimitOverride: teamLimitValue,
  whatsappNumberLimitOverride: teamLimitValue,
});

/**
 * Limites de pessoas, unidades e números da conta (SEG-22). `null` em um campo
 * = volta ao padrão do plano. Mesmo desenho da cota de mensagens, com trilha e
 * reversão.
 */
export async function setTenantTeamLimits(tenantId: string, limits: unknown): Promise<ActionResult> {
  await requireSuperadmin();
  const parsed = teamLimitsSchema.safeParse(limits);
  if (!parsed.success) return { ok: false, code: "validation", error: "Cada limite é um número inteiro de 1 a 1000, ou o padrão do plano." };

  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, userLimitOverride: true, unitLimitOverride: true, whatsappNumberLimitOverride: true },
  });
  if (!before) return { ok: false, error: "Cliente não encontrado." };

  await adminSetTeamLimits(tenantId, parsed.data);
  await recordChange({
    event: "admin.team_limits_changed",
    target: { type: "Tenant", id: tenantId, label: before.name },
    before: {
      userLimitOverride: before.userLimitOverride,
      unitLimitOverride: before.unitLimitOverride,
      whatsappNumberLimitOverride: before.whatsappNumberLimitOverride,
    },
    after: parsed.data,
    tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
  return { ok: true, info: "Limites do cliente atualizados." };
}

/**
 * Ajusta o período de teste da conta. `days` conta a partir de agora
 * (null = encerra o teste na hora, e a IA para até a pessoa assinar).
 */
export async function setTenantTrial(tenantId: string, days: number | null) {
  await requireSuperadmin();

  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, trialEndsAt: true },
  });
  if (!before) return;

  const endsAt = days == null ? null : new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await adminSetTrialEndsAt(tenantId, endsAt);

  await recordChange({
    event: "admin.trial_changed",
    target: { type: "Tenant", id: tenantId, label: before.name },
    before: { trialEndsAt: before.trialEndsAt },
    after: { trialEndsAt: endsAt },
    meta: { dias: days },
    tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
}

export type CreateAccountResult = {
  ok: boolean;
  error?: string;
  /** Só volta quando o admin deixou a senha em branco. Mostrar UMA vez. */
  tempPassword?: string;
  email?: string;
};

const createAccountSchema = z.object({
  tenantName: z.string().trim().min(1, "Informe o nome do cliente"),
  email: z.string().trim().toLowerCase().email("E-mail inválido"),
  // Vazio = gerar senha provisória (que já nasce dentro da política); qualquer
  // senha digitada segue a mesma regra de todo mundo.
  password: z.union([z.literal(""), strongPassword()]),
  role: z.enum(["OWNER", "SUPERADMIN"]),
  planKey: z.enum(["FREE", "STARTER", "PRO", "BUSINESS"]),
});

/** Cria uma conta (qualquer papel, qualquer plano) pelo painel admin. */
export async function createAccount(
  _prev: CreateAccountResult | null,
  formData: FormData,
): Promise<CreateAccountResult> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  await requireSuperadmin();

  const parsed = createAccountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  const result = await adminCreateAccount(parsed.data);
  if (!result.ok) return { ok: false, error: result.error };

  // A senha provisória fica FORA do log, mesmo tendo sido gerada aqui: o
  // redator já a removeria, e registrar que ela existiu é o suficiente para a
  // trilha. Criar uma conta com papel de admin é o que realmente interessa.
  const created = await prisma.tenant.findFirst({
    where: { users: { some: { email: parsed.data.email } } },
    select: { id: true, name: true },
    orderBy: { createdAt: "desc" },
  });

  await recordAudit({
    event: "admin.account_created",
    target: { type: "Tenant", id: created?.id ?? parsed.data.email, label: parsed.data.tenantName },
    after: {
      tenantName: parsed.data.tenantName,
      email: parsed.data.email,
      role: parsed.data.role,
      planKey: parsed.data.planKey,
    },
    meta: { senhaGerada: Boolean(result.tempPassword) },
    tenantId: created?.id ?? null,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
  return { ok: true, email: parsed.data.email, tempPassword: result.tempPassword };
}

export type AdminPasswordResult = { ok: boolean; error?: string; email?: string; tempPassword?: string };

/**
 * Admin troca a senha de um usuário comum. Vazio gera uma provisória, mostrada
 * uma vez; digitada, segue a política de senha forte. A senha nunca vai para a
 * trilha — só o fato de ter sido trocada, por quem e para quem.
 */
export async function adminChangeUserPassword(
  userId: string,
  password: string,
): Promise<AdminPasswordResult> {
  await requireSuperadmin();

  const parsed = z
    .object({
      userId: z.string().min(1),
      password: z.union([z.literal(""), strongPassword()]),
    })
    .safeParse({ userId, password: typeof password === "string" ? password : "" });
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  const result = await adminSetUserPassword(parsed.data.userId, parsed.data.password);
  if (!result.ok) return result;

  await recordAudit({
    event: "admin.user_password_changed",
    target: { type: "User", id: parsed.data.userId, label: result.email },
    meta: { email: result.email, senhaGerada: Boolean(result.tempPassword) },
    tenantId: result.tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
  return { ok: true, email: result.email, tempPassword: result.tempPassword };
}
