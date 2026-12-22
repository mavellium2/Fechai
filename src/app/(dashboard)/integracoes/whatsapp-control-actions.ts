"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/session";
import { resolveUnitId } from "@/modules/units/units";
import { prisma } from "@/lib/prisma";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import { isEvolutionEnabled, isWhatsappProviderName } from "@/modules/whatsapp/instances";
import { closeWhatsappIncidents } from "@/modules/whatsapp/incidents";
import { isContactSuppressed, manualBlockFilter } from "@/modules/whatsapp/contact-suppression";
import { MAX_BLOCKED_NUMBERS, canonicalPhone, formatBlockedPhone, isBlockablePhone } from "@/modules/whatsapp/blocklist";
import { recordAudit } from "@/modules/audit/log";
import { reopenUnblockedRecipients } from "@/modules/broadcasts/unblock";
import { logProtectedFailure } from "@/lib/protected-log";
import { tenantCanUseMetaWhatsapp, META_WHATSAPP_NOT_ENABLED, EVOLUTION_WHATSAPP_NOT_ENABLED, instanceKey, type WhatsappControlResult } from "./whatsapp-access";

/** Posição vinda da tela: Server Action é endpoint público, então só inteiro pequeno passa. */
function validQrSlot(slot: unknown): number {
  return typeof slot === "number" && Number.isInteger(slot) && slot >= 0 && slot <= 19 ? slot : 0;
}

/**
 * Desconecta UMA das conexões da conta e marca como desconectada no banco — a
 * outra segue atendendo. Alternativa ao "desligar" (que só cala o agente): aqui
 * o número inteiro sai — na Evolution, voltar exige novo QR. Se o provedor
 * falhar, retorna o erro sem marcar como desconectado (senão enganaríamos a
 * tela).
 *
 * O provedor vem da tela e é validado aqui: Server Action é um endpoint
 * público, e "qualquer string" cairia na conexão errada.
 */
export async function disconnectWhatsapp(requested: string, requestedUnit?: string, requestedSlot?: number): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  if (!isWhatsappProviderName(requested)) {
    return { ok: false, error: "Conexão de WhatsApp inválida." };
  }
  const slot = requested === "evolution" ? validQrSlot(requestedSlot) : 0;
  const instance = await prisma.whatsappInstance.findUnique({
    where: instanceKey(tenantId, requested, unitId, slot),
  });
  if (!instance?.externalId) return { ok: false, error: "Nenhum número conectado." };
  const provider = getWhatsAppProviderForInstance(instance);
  if (!provider.isConfigured()) return { ok: false, error: "O provedor do WhatsApp não está configurado." };

  try {
    await provider.disconnect(instance.externalId);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    logProtectedFailure("[whatsapp] falha ao desconectar no provedor");

    // A sessão já ter caído NÃO é erro para quem clicou: a pessoa queria o
    // número fora do ar, e ele está. Antes a tela devolvia o erro cru do
    // provedor ("Evolution logout falhou (404)"), que fala de uma API que o
    // dono da clínica não conhece e sugere que a ação falhou — quando na
    // verdade não havia nada para desligar. 404 = instância não existe mais,
    // 400/500 = o provedor acha que já está fechada. Nos três, o resultado
    // que o usuário pediu já é verdade: seguimos e marcamos desconectado.
    const jaEstavaFora = provider.name === "evolution" && /\((400|404|500)\)/.test(message);
    if (!jaEstavaFora) {
      return {
        ok: false,
        error:
          "Não foi possível desconectar agora. Tente de novo em alguns minutos — " +
          "se continuar, conecte o número de novo em \"Conectar outro número\".",
      };
    }
  }

  await prisma.whatsappInstance.update({
    where: instanceKey(tenantId, requested, unitId, slot),
    data: { status: "disconnected" },
  });
  // Desligado pelo painel é decisão, não falha: uma queda em aberto termina aqui.
  await closeWhatsappIncidents(tenantId, requested, new Date(), instance.id);

  // Não revertível: religar o WhatsApp exige ler um QR code novo no aparelho,
  // e nenhum campo do banco faz isso. O evento registra o fato — a tela do
  // log não oferece desfazer para o que só o cliente consegue refazer.
  await recordAudit({
    event: "whatsapp.disconnected",
    target: {
      type: "WhatsappInstance",
      id: instance.id,
      label: requested === "meta" ? "WhatsApp oficial" : "WhatsApp",
    },
    before: { status: instance.status, provider: requested },
    after: { status: "disconnected", provider: requested },
  });

  revalidatePath("/integracoes", "layout");
  revalidatePath("/inicio");
  return {
    ok: true,
    info:
      provider.name === "meta"
        ? "WhatsApp oficial desconectado do fechai. As credenciais foram preservadas para reconectar."
        : "WhatsApp desconectado. Para voltar, gere um novo código.",
  };
}

/**
 * Pausa/retoma o agente que atende o WhatsApp (o principal, ou o mais antigo
 * se nenhum for marcado como principal). Espelha o `enabled` da página de
 * agentes — o mesmo campo que o `runAgentTurn` respeita para calar o bot.
 */
export async function setWhatsappAgentEnabled(enabled: boolean): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const agent = await prisma.agent.findFirst({
    where: { tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true, name: true },
  });
  if (!agent) return { ok: false, error: "Nenhum agente nesta conta." };

  await prisma.agent.update({ where: { tenantId, id: agent.id }, data: { enabled } });
  revalidatePath("/integracoes", "layout");
  revalidatePath("/agentes");
  revalidatePath(`/agentes/${agent.id}`);
  revalidatePath("/inicio");
  return { ok: true, info: enabled ? `${agent.name} voltou a responder.` : `${agent.name} parou de responder.` };
}

/**
 * Liga/desliga o agente em UMA conexão. Desligado, o número só recebe: as
 * mensagens entram em Conversas para a equipe, sem resposta nem follow-up
 * automático — é o "Meta só para Disparos". A outra conexão não muda.
 */
export async function setWhatsappAgentReplies(
  requested: string,
  enabled: boolean,
  requestedUnit?: string,
  requestedSlot?: number,
): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  if (!isWhatsappProviderName(requested) || typeof enabled !== "boolean") {
    return { ok: false, error: "Conexão de WhatsApp inválida." };
  }
  if (requested === "meta" && !(await tenantCanUseMetaWhatsapp(tenantId))) {
    return { ok: false, error: META_WHATSAPP_NOT_ENABLED };
  }
  if (requested === "evolution" && !(await isEvolutionEnabled(tenantId))) {
    return { ok: false, error: EVOLUTION_WHATSAPP_NOT_ENABLED };
  }
  // SEG-07: só o número desta unidade; os das outras unidades não mudam.
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const updated = await prisma.whatsappInstance.updateMany({
    where: {
      tenantId,
      provider: requested,
      unitId,
      // Cada número por QR tem o seu interruptor; sem posição, vale o primeiro.
      ...(requested === "evolution" ? { slot: validQrSlot(requestedSlot) } : {}),
    },
    data: { agentReplies: enabled },
  });
  if (updated.count === 0) return { ok: false, error: "Esta conexão ainda não foi configurada." };

  revalidatePath("/integracoes", "layout");
  return {
    ok: true,
    info: enabled
      ? "O agente volta a responder quem escreve para este número."
      : "O agente não responde mais por este número. As mensagens continuam chegando em Conversas.",
  };
}

/** Este número (QR) ignora mensagens de grupo? Regra do número; a da conta é o padrão. */
export async function setWhatsappNumberIgnoreGroups(
  requestedUnit: string | undefined,
  requestedSlot: number | undefined,
  ignore: boolean,
): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  if (typeof ignore !== "boolean") return { ok: false, error: "Valor inválido." };
  if (!(await isEvolutionEnabled(tenantId))) return { ok: false, error: EVOLUTION_WHATSAPP_NOT_ENABLED };
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const updated = await prisma.whatsappInstance.updateMany({
    where: { tenantId, provider: "evolution", unitId, slot: validQrSlot(requestedSlot) },
    data: { ignoreGroups: ignore },
  });
  if (updated.count === 0) return { ok: false, error: "Este número ainda não foi configurado." };
  revalidatePath("/integracoes", "layout");
  return {
    ok: true,
    info: ignore ? "Este número ignora mensagens de grupos." : "Este número passa a responder em grupos.",
  };
}

/** Configura se o agente ignora mensagens de grupos do WhatsApp (padrão da conta). */
export async function setWhatsappIgnoreGroups(ignore: boolean): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  await prisma.tenant.update({ where: { id: tenantId }, data: { whatsappIgnoreGroups: ignore } });
  revalidatePath("/integracoes", "layout");
  return {
    ok: true,
    info: ignore ? "O agente ignora mensagens de grupos." : "O agente passa a responder em grupos.",
  };
}

/**
 * Bloqueia um número: o agente passa a ignorar tudo que vier dele.
 *
 * Guarda a forma canônica (`canonicalPhone`) e não o que foi digitado — é o
 * que permite casar com o JID que o WhatsApp entrega. Bloquear duas vezes o
 * mesmo número (digitado com e sem o 55, por exemplo) não é erro: cai na mesma
 * chave e a tela só confirma que já está lá.
 */
export async function blockWhatsappNumber(
  phone: string,
  label: string,
): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");

  if (!isBlockablePhone(phone)) {
    return { ok: false, error: "Número incompleto — informe DDD e o número." };
  }
  const canonical = canonicalPhone(phone);
  const trimmedLabel = label.trim().slice(0, 60);

  const existing = await prisma.whatsappBlockedNumber.findUnique({
    where: { tenantId_phone: { tenantId, phone: canonical } },
    select: { id: true },
  });
  if (existing || await isContactSuppressed(prisma, tenantId, phone)) {
    return { ok: true, info: `${formatBlockedPhone(canonical)} já estava bloqueado.` };
  }

  // Teto conferido só quando vai mesmo inserir: quem reenvia um número que já
  // está na lista não pode tomar "lista cheia" por uma linha que não criaria.
  const count = await prisma.whatsappBlockedNumber.count({ where: { tenantId, ...manualBlockFilter } });
  if (count >= MAX_BLOCKED_NUMBERS) {
    return {
      ok: false,
      error: `Limite de ${MAX_BLOCKED_NUMBERS} números bloqueados. Para calar o agente em massa, pause o agente ou ignore grupos.`,
    };
  }

  await prisma.whatsappBlockedNumber.create({
    data: { tenantId, phone: canonical, label: trimmedLabel || null },
  });

  revalidatePath("/integracoes", "layout");
  revalidatePath("/configuracoes");
  return { ok: true, info: `${formatBlockedPhone(canonical)} bloqueado. O agente vai ignorá-lo.` };
}

/** Desbloqueia (remove da lista). O histórico anterior ao bloqueio continua
 *  em Conversas — bloquear nunca apagou nada. */
export async function unblockWhatsappNumber(id: string): Promise<WhatsappControlResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");

  const row = await prisma.whatsappBlockedNumber.findFirst({
    where: { id, tenantId, ...manualBlockFilter },
    select: { phone: true },
  });
  // deleteMany com o tenantId no where: um id de outra conta apaga 0 linhas em
  // vez de apagar a linha alheia.
  const { count } = await prisma.whatsappBlockedNumber.deleteMany({ where: { id, tenantId, ...manualBlockFilter } });
  if (!count || !row) return { ok: false, error: "Esse número não está na lista." };

  const reopened = await reopenUnblockedRecipients(tenantId, row.phone);
  revalidatePath("/integracoes", "layout");
  revalidatePath("/configuracoes");
  revalidatePath("/disparos");
  return {
    ok: true,
    info:
      reopened > 0
        ? `Número desbloqueado. O agente volta a responder e ${reopened === 1 ? "1 envio pendente voltou" : `${reopened} envios pendentes voltaram`} para a fila de Disparos.`
        : "Número desbloqueado. O agente volta a responder.",
  };
}
