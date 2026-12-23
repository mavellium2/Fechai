"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { payloadTooLarge } from "@/lib/rate-limit";
import { requireSuperadmin } from "@/lib/session";
import type { ActionResult } from "@/components/ui/toast/types";
import { beginSupportAccess, currentSupportAccess, endSupportAccess } from "@/modules/admin/support-access";
import { requestSupportConversationAccess } from "@/modules/admin/support-conversation-access";
import { recordAudit } from "@/modules/audit/log";
import { revertAuditLog } from "@/modules/admin/audit-revert";
import { requestContext } from "@/lib/request-context";
import { blockIp, unblockIp, ipActivity } from "@/modules/auth/ip-block";

export type ImpersonateResult = { ok: boolean; error?: string };

/** Entra no painel do cliente. O acesso fica na trilha e o Dono é avisado. */
export async function impersonateUser(userId: string): Promise<ImpersonateResult> {
  const session = await requireSuperadmin({ allowSupport: true });
  const result = await beginSupportAccess({ id: session.user.id, email: session.user.email ?? null, tenantId: session.user.tenantId }, userId);
  if (!result.ok) return result;
  redirect("/inicio");
}

/** Pede ao Dono a liberação das conversas, quando a clínica exige aprovação. */
export async function requestConversationApproval(): Promise<ActionResult> {
  const { user } = await requireSuperadmin({ allowSupport: true });
  const access = await currentSupportAccess(user.id);
  if (!access) return { ok: false, error: "O acesso a este painel venceu. Abra de novo pelo admin." };
  const result = await requestSupportConversationAccess({ id: user.id, email: user.email ?? null }, access);
  if (!result.ok) return result;
  revalidatePath("/", "layout");
  return { ok: true, info: result.created ? "Pedido enviado ao painel do Dono." : "Já existe um pedido em andamento." };
}

/** Sai do painel do cliente e volta à lista. */
export async function stopImpersonation() {
  const session = await requireSuperadmin({ allowSupport: true });
  const ended = await endSupportAccess({ id: session.user.id, email: session.user.email ?? null });
  if (!ended) redirect("/inicio");
  revalidatePath("/admin/clientes");
  redirect("/admin/clientes");
}

/* ------------------------------------------------------------------ *
 * Trilha de auditoria.
 * ------------------------------------------------------------------ */

export type RevertResultAction = { ok: boolean; error?: string; info?: string };

/**
 * Desfaz um evento da trilha (`/admin/configuracoes/historico`).
 *
 * A regra de quem pode e o que aceita undo mora em `modules/admin/audit-revert.ts`,
 * não aqui: esta action só garante o papel e revalida as telas. Reverter é uma
 * escrita no banco a partir de um snapshot, e as checagens que a tornam segura
 * (whitelist de modelo e campo, evento já revertido, alvo inexistente) são as
 * mesmas quer venham da tela, quer venham de uma chamada direta.
 */
export async function revertAuditEvent(logId: string): Promise<RevertResultAction> {
  const session = await requireSuperadmin();

  const result = await revertAuditLog(logId, {
    id: session.user.id,
    email: session.user.email ?? null,
  });

  if (!result.ok) return { ok: false, error: result.error };

  // A reversão pode ter mexido em qualquer tela do produto — plano, agente,
  // documento, contato. Revalidar só /admin/configuracoes/historico deixaria o admin olhando um
  // painel de contas que ainda mostra o valor antigo.
  revalidatePath("/admin/configuracoes/historico");
  revalidatePath("/admin/clientes");
  revalidatePath("/inicio");
  revalidatePath("/agentes");
  return { ok: true, info: result.info };
}

/* ------------------------------------------------------------------ *
 * Bloqueio de IP.
 * ------------------------------------------------------------------ */

export type IpBlockResult = { ok: boolean; error?: string; info?: string };

const blockIpSchema = z.object({
  // Sem validar formato de IP: o valor não é digitado, vem do próprio log, e
  // uma regex de IPv4 recusaria os IPv6 que o `x-forwarded-for` entrega de
  // verdade. O que importa é não ser vazio nem gigante.
  ip: z.string().trim().min(3, "IP inválido").max(64, "IP inválido"),
  reason: z
    .string()
    .trim()
    .min(3, "Diga por que está bloqueando")
    .max(280, "Motivo muito longo"),
  duration: z.string().trim().default("permanente"),
});

/**
 * Bloqueia um IP do login.
 *
 * O motivo é obrigatório de propósito: um bloqueio sem motivo é impossível de
 * revisar depois — quem encontra a linha meses adiante não tem como decidir se
 * ela ainda faz sentido, e acaba mantendo por medo ou removendo às cegas.
 */
export async function blockIpAddress(formData: FormData): Promise<IpBlockResult> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const session = await requireSuperadmin();

  const parsed = blockIpSchema.safeParse({
    ip: formData.get("ip"),
    reason: formData.get("reason"),
    duration: formData.get("duration") ?? "permanente",
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  const { ip, reason, duration } = parsed.data;

  // O IP de quem está bloqueando. Trancar a si mesmo para fora do painel é um
  // erro sem caminho de volta pela interface: o próximo login já viria barrado,
  // e desbloquear exige justamente estar logado.
  const context = await requestContext();
  if (context.ip === ip) {
    return { ok: false, error: "Este é o seu próprio IP — você ficaria sem acesso ao painel." };
  }

  const activity = await ipActivity(ip);
  const block = await blockIp({
    ip,
    reason,
    duration,
    actor: { id: session.user.id, email: session.user.email ?? null },
    lastEmail: activity.lastEmail,
    attempts: activity.total,
  });

  await recordAudit({
    event: "admin.ip_blocked",
    target: { type: "BlockedIp", id: ip, label: ip },
    after: {
      ip,
      reason,
      expiresAt: block.expiresAt,
    },
    meta: {
      tentativas: activity.total,
      falhas: activity.failures,
      contasTentadas: activity.distinctEmails,
      ultimoEmail: activity.lastEmail,
    },
    // Bloqueio é da plataforma, não de uma conta: sem tenant, senão o evento
    // apareceria como se pertencesse à conta do admin que bloqueou.
    tenantId: null,
  });

  revalidatePath("/admin/configuracoes/historico");
  return {
    ok: true,
    info: block.expiresAt
      ? `IP bloqueado até ${block.expiresAt.toLocaleString("pt-BR")}.`
      : "IP bloqueado até você desbloquear.",
  };
}

/** Solta o IP. O evento fica na trilha — desbloquear não apaga o histórico. */
export async function unblockIpAddress(ip: string): Promise<IpBlockResult> {
  await requireSuperadmin();

  const removed = await unblockIp(ip);
  if (!removed) return { ok: false, error: "Este IP não está bloqueado." };

  await recordAudit({
    event: "admin.ip_unblocked",
    target: { type: "BlockedIp", id: ip, label: ip },
    before: { ip, reason: removed.reason },
    tenantId: null,
  });

  revalidatePath("/admin/configuracoes/historico");
  return { ok: true, info: "IP desbloqueado — o acesso volta a funcionar." };
}
