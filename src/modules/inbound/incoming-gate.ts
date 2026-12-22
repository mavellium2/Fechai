import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { systemScope } from "@/lib/tenant-scope";
import { getOrCreateConversation } from "@/modules/crm/conversation";
import { handleHandoffGroupEvent } from "@/modules/agent-engine/handoff-group";
import { learnTeamMemberLid } from "@/modules/crm/team-whatsapp";
import { handleTeamLinkCommand } from "@/modules/crm/team-whatsapp-command";
import { isPhoneBlocked } from "@/modules/whatsapp/blocklist";
import { handleBlockButton, isBlockButton } from "./button-reply";
import { ok, type AcceptedMessage, type IncomingWebhookResult } from "./incoming-result";
import { agentRepliesOn, isWhatsappProviderName, setConversationChannel } from "@/modules/whatsapp/instances";
import type { IncomingMessage, WhatsAppProvider } from "@/modules/whatsapp/provider";

/**
 * As portas da entrada, na ordem em que precisam acontecer: quem é barrado aqui
 * não abre conversa, não cria cadastro e não baixa mídia. A única exceção é o
 * pedido para parar de quem fala com um número só de Disparos.
 */
export type GateDecision =
  | { kind: "stop"; result: IncomingWebhookResult }
  | { kind: "accept"; message: AcceptedMessage };

const stop = (result: IncomingWebhookResult): GateDecision => ({ kind: "stop", result });

async function findReceivingInstance(incoming: IncomingMessage, provider: WhatsAppProvider) {
  // A conta ainda não é conhecida: é o próprio número que diz de quem é o evento.
  return systemScope("webhook: conta pelo número", () => prisma.whatsappInstance.findFirst({
    where: { externalId: incoming.instanceExternalId, provider: provider.name },
    select: {
      id: true,
      unitId: true,
      tenantId: true,
      status: true,
      agentReplies: true,
      ignoreGroups: true,
      tenant: { select: { whatsappIgnoreGroups: true, evolutionWhatsappEnabled: true } },
    },
  }));
}

type ReceivingInstance = NonNullable<Awaited<ReturnType<typeof findReceivingInstance>>>;

/** Bloqueio, comandos da equipe e grupos. */
async function stopBeforeConversation(
  tenantId: string,
  instance: ReceivingInstance,
  incoming: IncomingMessage,
  provider: WhatsAppProvider,
): Promise<IncomingWebhookResult | null> {
  if (
    !incoming.isGroup &&
    (await isPhoneBlocked(tenantId, incoming.fromPhone))
  ) {
    return ok({ ignored: "número bloqueado" });
  }
  // `#vincular CÓDIGO` da equipe (CRM-05) vem antes de "ignorar grupos": essa
  // regra é sobre o agente responder em grupo, não sobre ler um comando. O
  // comando nunca abre conversa nem cadastro.
  if ((await handleTeamLinkCommand({ tenantId, incoming, provider })).handled) {
    return ok({ ok: true, silent: "whatsapp da equipe" });
  }
  // Evento de grupo com o número e o LID de quem escreveu ensina o LID de quem
  // é da equipe (nunca lança). Só número já confirmado é atualizado.
  if (incoming.isGroup && incoming.groupSender?.phone && incoming.groupSender.lid) {
    await learnTeamMemberLid(tenantId, incoming.groupSender.phone, incoming.groupSender.lid);
  }
  // Grupo de transbordo (CRM-08): "assumo"/👍/"#ia" no aviso. Antes de
  // "ignorar grupos" pelo mesmo motivo do `#vincular`, e sempre calado para o
  // agente: nada desse grupo vira conversa, cadastro ou turno.
  if ((await handleHandoffGroupEvent({ tenantId, incoming, provider })).handled) {
    return ok({ ok: true, silent: "grupo de transbordo" });
  }
  // A regra é do número; vazia, vale a da conta.
  if (incoming.isGroup && (instance.ignoreGroups ?? instance.tenant?.whatsappIgnoreGroups))
    return ok({ ignored: "grupo" });
  return null;
}

async function isAlreadyRecorded(incoming: IncomingMessage): Promise<boolean> {
  if (incoming.isReaction || !incoming.messageKeyId) return false;
  const existing = await prisma.message.findUnique({
    where: { whatsappMessageId: incoming.messageKeyId },
    select: { id: true },
  });
  return existing !== null;
}

/**
 * Meta só para Disparos não é uma segunda entrada do atendimento. O mesmo
 * número pode estar no QR e os ids dos dois provedores não coincidem.
 * Interromper antes de mídia, conversa e canal também evita que um eco da
 * Meta pause o agente ou tome o atendimento do QR.
 */
async function handleBroadcastOnlyNumber(
  tenantId: string,
  incoming: IncomingMessage,
  provider: WhatsAppProvider,
): Promise<IncomingWebhookResult> {
  // O pedido explícito para parar precisa valer mesmo sem importar conversas.
  if (!incoming.isFromMe && !incoming.isReaction && !incoming.isGroup &&
      incoming.viaButton && isBlockButton(incoming.text)) {
    const { conversation } = await getOrCreateConversation(
      tenantId, incoming.fromPhone, incoming.fromName, { whatsappName: incoming.fromName },
    );
    const blocked = await handleBlockButton({
      tenantId, conversationId: conversation.id, phone: incoming.fromPhone,
      externalId: incoming.instanceExternalId, provider,
      text: incoming.text, messageKeyId: incoming.messageKeyId,
    });
    return blocked.handled
      ? ok({ ok: true, silent: "pediu para parar (botão)" })
      : { body: { error: "falha ao registrar pedido para parar" }, status: 500 };
  }
  return ok({ ok: true, ignored: "Meta somente para disparos" });
}

export async function passIncomingGate(incoming: IncomingMessage, provider: WhatsAppProvider): Promise<GateDecision> {
  const instance = await findReceivingInstance(incoming, provider);
  if (!instance || (instance.status && instance.status !== "connected")) {
    return stop(ok({ ignored: "instância desconhecida ou desconectada" }));
  }
  // QR desligado pelo admin: a sessão segue de pé no provedor e ainda entrega
  // eventos. 200 `ignored`, como o resto — erro faria a Evolution reentregar.
  if (provider.name === "evolution" && instance.tenant?.evolutionWhatsappEnabled === false) {
    return stop(ok({ ignored: "whatsapp por QR desligado pelo administrador" }));
  }

  const tenantId = instance.tenantId;
  const early = await stopBeforeConversation(tenantId, instance, incoming, provider);
  if (early) return stop(early);

  // Reentrega de lote não consome a proteção de rajada dos eventos ainda novos.
  if (await isAlreadyRecorded(incoming)) return stop(ok({ ok: true, silent: "mensagem já registrada" }));

  if (provider.name === "meta" && !agentRepliesOn(instance)) {
    return stop(await handleBroadcastOnlyNumber(tenantId, incoming, provider));
  }

  const rateKey = `${provider.name}:${incoming.instanceExternalId}`;
  const burst = await rateLimit("whatsapp:instance", rateKey, 120, 60);
  if (!burst.allowed) {
    console.warn("[whatsapp webhook] limite de taxa atingido na instância");
    return stop(provider.name === "meta"
      ? { body: { error: "limite de taxa" }, status: 429 }
      : ok({ ignored: "limite de taxa" }));
  }

  // Com as duas conexões de pé, a conversa lembra por qual o contato fala: é
  // desse número que saem a resposta manual, o follow-up e o lembrete.
  // SEG-07: e qual número exato, porque a conta pode ter um por unidade.
  const trackChannel: AcceptedMessage["trackChannel"] = (conversation) =>
    isWhatsappProviderName(provider.name)
      ? setConversationChannel(tenantId, conversation, provider.name, { instanceId: instance.id })
      : Promise.resolve();

  return { kind: "accept", message: { incoming, provider, tenantId, instance, trackChannel } };
}
