import { prisma } from "@/lib/prisma";
import { appendMessage, getOrCreateConversation } from "@/modules/crm/conversation";
import { resolveAgent, runAgentTurn } from "@/modules/agent-engine/orchestrator";
import { recordLeadAdOrigin } from "@/modules/campaign-reports/record";
import { handleSurveyReply } from "@/modules/satisfaction/capture";
import { unitAgentId } from "@/modules/units/units";
import { UNTRANSCRIBED_AUDIO } from "@/modules/voice/received-audio";
import { isPhoneBlocked } from "@/modules/whatsapp/blocklist";
import { handleBlockButton, isBlockButton } from "./button-reply";
import { contactWhatsappInbound } from "@/modules/whatsapp/inbound-proof";
import { ok, type AcceptedMessage, type IncomingConversation, type IncomingWebhookResult } from "./incoming-result";
import { agentRepliesOn } from "@/modules/whatsapp/instances";
import { CONTACT_SETTLE_MS, isStaleIncoming } from "@/modules/agent-engine/turn-guards";
import { receiveAudio } from "./receive-audio";
import { sendAgentReply } from "@/modules/whatsapp/send-agent-reply";

/** Mensagem escrita pelo contato: abre a conversa, atende pedidos fixos e chama o agente. */

type ReceivedAudio = Awaited<ReturnType<typeof receiveAudio>> | null;
type Agent = Awaited<ReturnType<typeof resolveAgent>>;
type ContactTurn = {
  message: AcceptedMessage;
  conversation: IncomingConversation;
  leadId: string;
  agent: Agent;
  received: ReceivedAudio;
  userMessage: string;
};

async function openContactConversation({ incoming, provider, tenantId, instance, trackChannel }: AcceptedMessage) {
  const { lead, conversation } = await getOrCreateConversation(
    tenantId,
    incoming.fromPhone,
    incoming.fromName,
    incoming.isGroup ? undefined : {
      originChannel: incoming.adOrigin ? "ad" : provider.name === "meta" ? "whatsapp_meta" : "whatsapp_qr",
      whatsappName: incoming.fromName,
    },
  );
  await trackChannel(conversation);
  // SEG-07: conversa sem agente, num número de unidade com agente próprio, fica
  // com o agente da unidade (fuso, expediente e base são os dele).
  const unitAgent = conversation.agentId ? null : await unitAgentId(tenantId, instance.unitId);
  const agent = await resolveAgent(tenantId, conversation.agentId ?? unitAgent ?? undefined);
  if (unitAgent && agent?.id === unitAgent) {
    await prisma.conversation.updateMany({ where: { id: conversation.id, tenantId, agentId: null }, data: { agentId: unitAgent } });
  }
  return { lead, conversation, agent };
}

/** Pesquisa e pedido para parar ficam fora do turno. Devolve o motivo do silêncio, ou `null`. */
async function handledOutsideTurn({ message, conversation, received, userMessage }: ContactTurn): Promise<string | null> {
  const { incoming, provider, tenantId } = message;
  // Resposta à pesquisa de satisfação (nota ou comentário): fica FORA do turno
  // — sem LLM, sem cota, sem `Message` e sem mexer em `lastInboundAt`. Quem
  // escreve outra coisa não é capturado e segue o atendimento normal.
  const survey = await handleSurveyReply({
    tenantId,
    conversationId: conversation.id,
    phone: incoming.fromPhone,
    externalId: incoming.instanceExternalId,
    provider,
    text: userMessage,
    replyId: incoming.replyId,
    messageKeyId: incoming.messageKeyId,
    hasAudio: incoming.hasAudio,
    audioUrl: received?.audioUrl,
  });
  if (survey.handled) return "pesquisa de satisfação";

  // Toque em "Bloquear" (botão do modelo): pedido de parar, fora do turno do agente.
  if (incoming.viaButton && !incoming.isGroup && isBlockButton(userMessage)) {
    const blocked = await handleBlockButton({
      tenantId,
      conversationId: conversation.id,
      phone: incoming.fromPhone,
      externalId: incoming.instanceExternalId,
      provider,
      text: userMessage,
      messageKeyId: incoming.messageKeyId,
    });
    if (blocked.handled) return "pediu para parar (botão)";
  }
  return null;
}

/** Por que o agente não responde a esta mensagem, ou `null` quando responde. */
function silentReason({ message, agent, received }: ContactTurn): string | null {
  // QR com resposta automática desligada ainda registra o atendimento humano.
  // A Meta somente para Disparos foi interrompida antes de abrir a conversa.
  if (!agentRepliesOn(message.instance)) return "agente não responde neste número";
  if (isStaleIncoming(message.incoming.occurredAt)) return "mensagem antiga";
  if (message.incoming.hasAudio && (!agent?.listenAudio || !received?.transcript)) {
    return agent?.listenAudio ? "áudio sem transcrição" : "áudio: opção desligada";
  }
  return null;
}

async function answerWithAgent({ message, conversation, leadId, agent, received, userMessage }: ContactTurn): Promise<IncomingWebhookResult> {
  const { incoming, provider, tenantId } = message;
  const whatsappInbound = contactWhatsappInbound(tenantId, provider.name, incoming);
  try {
    const { reply, status, replyMessageId, media, recessTemplate } = await runAgentTurn({
      tenantId,
      conversationId: conversation.id,
      leadId,
      agentId: conversation.agentId ?? undefined,
      userMessage,
      settleMs: CONTACT_SETTLE_MS,
      incomingWasAudio: incoming.hasAudio,
      incomingAudioUrl: received?.audioUrl,
      incomingAudioSeconds: received?.seconds,
      incomingMessageKeyId: incoming.messageKeyId,
      whatsappInbound,
    });
    if (status !== "ok" || !reply) return ok({ ok: true, silent: status });
    if (!incoming.isGroup && await isPhoneBlocked(tenantId, incoming.fromPhone)) return ok({ ignored: "número bloqueado" });

    await sendAgentReply({
      tenantId,
      conversationId: conversation.id,
      phone: incoming.fromPhone,
      externalId: incoming.instanceExternalId,
      provider,
      reply,
      replyMessageId,
      recessTemplate,
      incomingWasAudio: incoming.hasAudio,
      agent,
      media,
    });
  } catch {
    console.error("[whatsapp webhook] falha ao processar turno");
    return { body: { error: "falha" }, status: 500 };
  }

  return ok({ ok: true });
}

export async function handleContactMessage(message: AcceptedMessage): Promise<IncomingWebhookResult> {
  const { incoming, provider, tenantId } = message;
  if (incoming.isReaction) return ok({ ok: true, silent: "reação do cliente" });

  const { lead, conversation, agent } = await openContactConversation(message);
  if (incoming.messageKeyId) {
    const existing = await prisma.message.findUnique({
      where: { whatsappMessageId: incoming.messageKeyId },
      select: { id: true },
    });
    if (existing) return ok({ ok: true, silent: "mensagem já registrada" });
  }
  // De qual anúncio o contato veio (nunca lança; o primeiro anúncio do lead vence).
  if (incoming.adOrigin && !incoming.isGroup && !lead.isTest) {
    await recordLeadAdOrigin({
      tenantId,
      leadId: lead.id,
      origin: incoming.adOrigin,
      at: incoming.occurredAt ?? new Date(),
      via: "webhook",
    });
  }
  const received = incoming.hasAudio
    ? await receiveAudio({
        incoming,
        provider,
        tenantId,
        conversationId: conversation.id,
        transcribe: Boolean(agent?.listenAudio),
      })
    : null;
  const userMessage =
    received?.transcript ?? (incoming.hasAudio ? UNTRANSCRIBED_AUDIO : incoming.text);

  const turn: ContactTurn = { message, conversation, leadId: lead.id, agent, received, userMessage };
  const handled = await handledOutsideTurn(turn);
  if (handled) return ok({ ok: true, silent: handled });

  const silent = silentReason(turn);
  if (silent) {
    await appendMessage(
      conversation.id,
      "user",
      userMessage,
      undefined,
      incoming.messageKeyId,
      received?.audioUrl,
      received?.seconds,
      contactWhatsappInbound(tenantId, provider.name, incoming),
    );
    return ok({ ok: true, silent });
  }
  return answerWithAgent(turn);
}
