"use server";

import bcrypt from "bcryptjs";
import { BCRYPT_COST } from "@/lib/password";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { signOut } from "@/auth";
import { revokeSessions } from "@/modules/auth/session-state";
import { z } from "zod";
import { MAX_AVATAR_BYTES, sniffAvatar } from "@/modules/account/avatar-file";
import { discardAvatar, storeAvatar } from "@/modules/account/avatar-store";
import { requirePermission, requireTenant } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge, rateLimit } from "@/lib/rate-limit";
import { requireProductAccess } from "@/lib/require-product";
import { strongPassword } from "@/lib/password-schema";
import { ensureAffiliate } from "@/modules/affiliates/service";
import { getAccountRoles } from "@/modules/affiliates/roles";
import { recordAudit, recordChange } from "@/modules/audit/log";
import { getServiceArea, saveServiceArea } from "@/modules/lead-insights/service-area-store";
import { cancelTeamWhatsappLink, removeTeamWhatsapp, startTeamWhatsappLink } from "@/modules/crm/team-whatsapp";

/** Foto de perfil da própria pessoa. A imagem já chega recortada do navegador; aqui vale o conteúdo. */
export async function updateAvatar(formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData, MAX_AVATAR_BYTES);
  if (tooLarge) return { ok: false, code: "validation", error: "A foto ficou grande demais. Escolha outra imagem." };

  const { session, tenantId } = await requireTenant();
  const userId = session.user.id;
  if (!(await rateLimit("account:avatar", `${tenantId}:${userId}`, 20, 3_600)).allowed) {
    return { ok: false, code: "validation", error: "Muitas trocas de foto em pouco tempo. Tente de novo em uma hora." };
  }

  const file = formData.get("photo");
  const bytes = file instanceof File ? Buffer.from(await file.arrayBuffer()) : null;
  const mime = bytes && sniffAvatar(bytes);
  if (!bytes || !mime) return { ok: false, code: "validation", error: "Use uma imagem JPG, PNG ou WebP." };

  const stored = await storeAvatar(tenantId, userId, bytes, mime);
  if (!stored.ok) return { ok: false, code: "server", error: "Não foi possível guardar a foto. Tente de novo." };
  return saveAvatar(tenantId, userId, session.user.email, stored.url);
}

export async function removeAvatar(): Promise<Result> {
  const { session, tenantId } = await requireTenant();
  return saveAvatar(tenantId, session.user.id, session.user.email, null);
}

async function saveAvatar(tenantId: string, userId: string, email: string | null | undefined, url: string | null): Promise<Result> {
  const before = await prisma.user.findUnique({ where: { id: userId, tenantId }, select: { avatarUrl: true } });
  await prisma.user.update({ where: { id: userId, tenantId }, data: { avatarUrl: url } });
  await discardAvatar(before?.avatarUrl);
  await recordAudit({ event: "account.avatar_updated", target: { type: "User", id: userId, label: email ?? userId } });
  // A foto também aparece no menu, que vive no layout do painel.
  revalidatePath("/", "layout");
  return { ok: true, info: url ? "Foto atualizada." : "Foto removida." };
}

type Result = { ok: boolean; error?: string; info?: string; code?: "validation" | "auth" | "forbidden" | "network" | "server" };

const profileSchema = z.object({
  name: z.string().trim().min(1, "Informe seu nome"),
});

export async function updateProfile(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { session } = await requireTenant();
  const parsed = profileSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  const before = await prisma.user.findUnique({
    where: { id: session.user.id, tenantId: session.user.tenantId },
    select: { name: true },
  });

  await prisma.user.update({
    where: { id: session.user.id, tenantId: session.user.tenantId },
    data: { name: parsed.data.name },
  });

  await recordChange({
    event: "account.profile_updated",
    target: { type: "User", id: session.user.id, label: session.user.email },
    before: { name: before?.name },
    after: { name: parsed.data.name },
  });

  // O nome exibido na sessão (JWT) só atualiza no próximo login — a página
  // relê do banco, então isso mantém o Server Component em dia.
  revalidatePath("/configuracoes");
  return { ok: true, info: "Perfil atualizado." };
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Informe a senha atual"),
    // Mesma política do cadastro (lib/password): senha NOVA nasce sob a regra
    // nova, mesmo que a atual seja de antes dela.
    newPassword: strongPassword(),
    confirmPassword: z.string().min(1, "Confirme a nova senha"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "As senhas não conferem",
    path: ["confirmPassword"],
  });

export async function changePassword(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { session } = await requireTenant();
  const parsed = passwordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  const user = await prisma.user.findUnique({ where: { id: session.user.id, tenantId: session.user.tenantId } });
  if (!user?.passwordHash) {
    return { ok: false, error: "Esta conta não tem senha configurada." };
  }

  const matches = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
  if (!matches) return { ok: false, error: "Senha atual incorreta." };

  // Senha temporária não pode virar a definitiva.
  if (user.mustChangePassword && parsed.data.newPassword === parsed.data.currentPassword) {
    return { ok: false, error: "Escolha uma senha diferente da temporária." };
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, BCRYPT_COST);
  await prisma.user.update({ where: { id: user.id, tenantId: user.tenantId }, data: { passwordHash, mustChangePassword: false } });
  // SEG-04: senha nova derruba todas as sessões abertas com a senha antiga.
  await revokeSessions(user.tenantId, user.id);

  // Sem `before`/`after`: a troca de senha é registrada como FATO, nunca como
  // estado. Guardar o hash antigo no log daria a quem lesse a trilha um alvo
  // de força bruta e, pior, um caminho para restaurar a senha anterior — o
  // oposto do que trocar a senha significa.
  await recordAudit({
    event: "auth.password_changed",
    target: { type: "User", id: user.id, label: user.email },
  });

  // A sessão deste aparelho também caiu: entra de novo com a senha nova. Na
  // personificação o suporte não é deslogado (a sessão é a dele, não do cliente).
  if (!session.user.impersonating) {
    await signOut({ redirect: false });
    redirect("/login?reset=1");
  }
  return { ok: true, info: "Senha alterada. As sessões abertas da pessoa foram encerradas." };
}

/**
 * "Sair de todos os dispositivos" (SEG-04): sobe a versão das sessões, o que
 * derruba todos os aparelhos na próxima requisição, inclusive este.
 */
export async function signOutEverywhere(): Promise<Result> {
  const { session, tenantId } = await requireTenant();
  const revoked = await revokeSessions(tenantId, session.user.id);
  if (!revoked) return { ok: false, error: "Não foi possível encerrar as sessões. Tente de novo." };
  await recordAudit({
    event: "auth.sessions_revoked",
    target: { type: "User", id: session.user.id, label: session.user.email },
  });
  if (!session.user.impersonating) {
    await signOut({ redirect: false });
    redirect("/login");
  }
  return { ok: true, info: "Sessões encerradas em todos os aparelhos da pessoa." };
}

/**
 * Liga/desliga os papéis da conta (usar o produto · ser afiliado).
 *
 * Os dois moram em lugares diferentes — `User.usesProduct` e a existência de
 * `Affiliate` — e esta ação é o único ponto que escreve os dois juntos, para
 * não haver duas telas com regras divergentes.
 *
 * Regras:
 *  - **Pelo menos um papel ativo.** Uma conta sem nenhum não teria painel; o
 *    pedido é recusado em vez de deixar a pessoa se trancar para fora.
 *  - **Sair do programa NÃO apaga o cadastro de afiliado.** O registro (código,
 *    indicações, comissões) fica; só some do menu. Apagar destruiria histórico
 *    de dinheiro e mataria links já divulgados — reativar devolve tudo, com o
 *    mesmo código.
 */
export async function updateAccountRoles(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { session } = await requireTenant();

  // Checkbox ausente no FormData = desmarcado.
  const wantsProduct = formData.get("usesProduct") === "on";
  const wantsAffiliate = formData.get("isAffiliate") === "on";

  if (!wantsProduct && !wantsAffiliate) {
    return {
      ok: false,
      error: "Escolha pelo menos uma opção — sua conta precisa de ao menos um uso.",
    };
  }

  const current = await getAccountRoles(session.user.id);

  if (wantsProduct !== current.usesProduct) {
    await prisma.user.update({
      where: { id: session.user.id, tenantId: session.user.tenantId },
      data: { usesProduct: wantsProduct },
    });
  }

  // Entrar no programa cria o cadastro (idempotente, mantém o código de quem
  // já teve um). Sair só desmarca — ver a nota acima sobre não apagar.
  if (wantsAffiliate && !current.isAffiliate) {
    await ensureAffiliate(session.user.id);
  } else if (!wantsAffiliate && current.isAffiliate) {
    // `OPTED_OUT`, e não `SUSPENDED`: saída voluntária não é punição, e a tela
    // de suspensão diz "fale com o suporte" — mensagem errada para quem
    // apertou o botão por vontade própria.
    await prisma.affiliate.update({
      where: { userId: session.user.id },
      data: { status: "OPTED_OUT" },
    });
  } else if (wantsAffiliate && current.isAffiliate) {
    // Volta ao programa com o MESMO código. Só reabre saída voluntária —
    // bloqueio do admin (`SUSPENDED`) não se desfaz por aqui.
    await prisma.affiliate.updateMany({
      where: { userId: session.user.id, status: "OPTED_OUT" },
      data: { status: "ACTIVE" },
    });
  }

  await recordChange({
    event: "account.roles_updated",
    target: { type: "User", id: session.user.id, label: session.user.email },
    // Só `usesProduct` é revertível pela trilha (está na whitelist): o papel de
    // afiliado mora na existência de um `Affiliate`, e desfazê-lo por regravar
    // um campo mexeria num cadastro com histórico de comissão. Quem precisa
    // volta pela própria tela, que já preserva o código.
    before: { usesProduct: current.usesProduct, afiliado: current.isAffiliate },
    after: { usesProduct: wantsProduct, afiliado: wantsAffiliate },
  });

  // O menu vive no layout do painel: revalidar só /configuracoes deixaria a
  // navegação desatualizada até a próxima navegação cheia.
  revalidatePath("/", "layout");
  return { ok: true, info: "Preferências atualizadas." };
}

/**
 * Área de atendimento: a cidade da clínica e as outras que ela atende. É a
 * régua de "dentro/fora do raio" da qualidade dos leads. Mudar a área
 * reclassifica os números na leitura — o que o agente registrou (a cidade que o
 * contato disse) não é regravado.
 */
export async function saveServiceAreaAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  // A área de atendimento é configuração da conta: Dono e Admin (SEG-05).
  const { session, tenantId } = await requirePermission("agentes:configurar");
  const before = await getServiceArea(tenantId);
  const saved = await saveServiceArea(tenantId, { baseCity: formData.get("baseCity"), cities: formData.get("cities") });
  if (!saved.ok) return { ok: false, error: saved.error };

  await recordChange({
    event: "account.service_area_updated",
    target: { type: "Tenant", id: tenantId, label: session.user.email },
    before: before ?? {},
    after: saved.area,
  });
  revalidatePath("/configuracoes");
  revalidatePath("/relatorios");
  return { ok: true, info: "Área de atendimento salva." };
}

// ------------------------------------------- WhatsApp pessoal na equipe (CRM-05)

export type TeamWhatsappResult = Result & { linkCode?: string; expiresAt?: string; phone?: string };

const TEAM_LINK_REFUSED: Record<"invalid" | "taken" | "already_verified", string> = {
  invalid: "Informe um celular do Brasil com DDD, por exemplo (11) 98765-4321.",
  taken: "Este número já está ligado a outra pessoa da equipe.",
  already_verified: "Este número já está confirmado no seu usuário.",
};

/**
 * Guarda o número como pendente e devolve o código de confirmação. O código só
 * existe nesta resposta: no banco fica o hash. Só quem usa o produto chega aqui
 * (`requireProductAccess`); quem só afilia não atende pelo grupo.
 */
export async function startTeamWhatsappAction(_prev: TeamWhatsappResult | null, formData: FormData): Promise<TeamWhatsappResult> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { session } = await requireProductAccess();
  const { id: userId, tenantId } = session.user;
  if (!(await rateLimit("crm:team-link:start", `${tenantId}:${userId}`, 10, 3_600)).allowed) {
    return { ok: false, code: "validation", error: "Muitos códigos gerados em pouco tempo. Tente de novo em uma hora." };
  }
  const result = await startTeamWhatsappLink(tenantId, userId, String(formData.get("phone") ?? ""));
  if (result.status !== "started") return { ok: false, code: "validation", error: TEAM_LINK_REFUSED[result.status] };

  await recordAudit({ event: "account.whatsapp_link_started", target: { type: "User", id: userId, label: session.user.email } });
  revalidatePath("/configuracoes");
  return { ok: true, info: "Código gerado. Mande a mensagem do seu WhatsApp.", linkCode: result.code,
    expiresAt: result.expiresAt.toISOString(), phone: result.phone };
}

export async function cancelTeamWhatsappAction(): Promise<Result> {
  const { session } = await requireProductAccess();
  await cancelTeamWhatsappLink(session.user.tenantId, session.user.id);
  revalidatePath("/configuracoes");
  return { ok: true, info: "Pedido cancelado." };
}

export async function removeTeamWhatsappAction(): Promise<Result> {
  const { session } = await requireProductAccess();
  const removed = await removeTeamWhatsapp(session.user.tenantId, session.user.id);
  if (removed) {
    await recordAudit({ event: "account.whatsapp_removed", target: { type: "User", id: session.user.id, label: session.user.email } });
  }
  revalidatePath("/configuracoes");
  return { ok: true, info: "WhatsApp desligado do seu usuário." };
}
