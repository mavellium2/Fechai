import { prisma } from "@/lib/prisma";
import { appendMessage, getOrCreateConversation } from "@/modules/crm/conversation";
import { notifyHandoffGroup } from "@/modules/crm/handoff";
import { closeHandoffNoticesTimed, markHandoffFirstReply } from "@/modules/crm/handoff-notice";
import { resolveAgent } from "@/modules/agent-engine/orchestrator";
import { moveLeadToStage } from "@/modules/crm/automatic-stage";
import { reflectHandoffInGroup, teamMemberName } from "@/modules/crm/handoff-panel";
import { phoneReplyGroupText } from "@/modules/crm/phone-reply";
import { recordCrmTrail, secondsBetween } from "@/modules/crm/trail";
import { recordReportEvent } from "@/modules/report-events/conversation";
import { isSurveyOutbound } from "@/modules/satisfaction/echo";
import { UNTRANSCRIBED_AUDIO } from "@/modules/voice/received-audio";
import { isOwnReminderEcho } from "@/modules/whatsapp/automated-echo";
import { ok, type AcceptedMessage, type IncomingConversation, type IncomingWebhookResult } from "./incoming-result";
import type { IncomingMessage } from "@/modules/whatsapp/provider";
import { shouldPauseAgentForReaction } from "@/modules/whatsapp/reactions";
import { receiveAudio } from "./receive-audio";

/**
 * O que saiu do próprio número da clínica (`fromMe`): reação do atendente, eco
 * do que o app enviou ou a equipe respondendo pelo celular. Os ecos vêm antes de
 * qualquer efeito: tratar um deles como equipe pausaria o agente.
 */

/** Reação do atendente assume a conversa, se o agente dela tiver a opção ligada. */
async function handleTeamReaction({ incoming, tenantId, trackChannel }: AcceptedMessage): Promise<void> {
  const existing = await prisma.lead.findFirst({
    where: { tenantId, phone: incoming.fromPhone },
    select: { conversation: { select: { agentId: true } } },
  });
  const reactionAgent = await resolveAgent(tenantId, existing?.conversation?.agentId ?? undefined);
  if (
    reactionAgent &&
    shouldPauseAgentForReaction({
      isReaction: incoming.isReaction,
      isFromMe: incoming.isFromMe,
      stopOnEmoji: reactionAgent.stopOnEmoji,
    })
  ) {
    const { lead, conversation } = await getOrCreateConversation(
      tenantId,
      incoming.fromPhone,
      incoming.fromName,
    );
    await trackChannel(conversation);
    const at = new Date();
    const marked = await prisma.conversation
      .update({
        where: { tenantId, id: conversation.id },
        data: { agentPaused: true, needsHuman: true },
      })
      .catch(() => null);
    if (marked && !lead.isTest) {
      await moveLeadToStage(tenantId, lead.id, "waiting_human", "user", {
        reason: "handoff", conversationId: conversation.id, key: incoming.messageKeyId ?? undefined, at,
      });
    }
    await notifyHandoffGroup(tenantId, reactionAgent.id, conversation.id, {
      isTest: lead.isTest,
      reason: "Atendente assumiu a conversa por reação no WhatsApp.",
      trigger: "reaction",
    });
    await recordReportEvent({ tenantId, conversationId: conversation.id, kind: "handoff",
      sourceKey: incoming.messageKeyId });
  }
}

/** Eco reconhecido antes de abrir a conversa (e, por isso, sem criar cadastro). */
async function isKnownEcho(tenantId: string, incoming: IncomingMessage): Promise<boolean> {
  // Respostas geradas pelo app também voltam como fromMe. Deduplicar antes
  // de baixar a mídia evita outro upload e outra bolha no histórico.
  if (incoming.messageKeyId) {
    const echo = await prisma.message.findUnique({
      where: { whatsappMessageId: incoming.messageKeyId },
      select: { id: true },
    });
    if (echo) return true;
  }
  // Lembrete enviado pela conta cujo histórico o worker ainda não gravou:
  // não é a equipe escrevendo e não pausa o agente (nem cria cadastro).
  return isOwnReminderEcho(tenantId, incoming.messageKeyId);
}

/** Eco que só a conversa revela. Devolve o motivo do silêncio, ou `null` quando é a equipe. */
async function echoInConversation(tenantId: string, conversationId: string, incoming: IncomingMessage): Promise<string | null> {
  // O que a pesquisa de satisfação envia não é `Message`: sem este
  // reconhecimento o eco viraria "atendente respondeu pelo celular" e
  // pausaria o agente.
  if (await isSurveyOutbound(tenantId, conversationId, incoming.messageKeyId, incoming.text)) {
    return "pesquisa de satisfação";
  }
  if (!incoming.hasAudio) {
    const recentEcho = await prisma.message.findFirst({
      where: {
        conversationId,
        role: "assistant",
        sentBy: "agent",
        content: incoming.text,
        createdAt: { gte: new Date(Date.now() - 15_000) },
      },
      select: { id: true },
    });
    if (recentEcho) return "fromMe eco";
  }
  return null;
}

async function recordPhoneReply(message: AcceptedMessage, conversation: IncomingConversation, responsible: string | null) {
  const { incoming, provider, tenantId } = message;
  const received = incoming.hasAudio
    ? await receiveAudio({
        incoming,
        provider,
        tenantId,
        conversationId: conversation.id,
        transcribe: true,
      })
    : null;
  const sent = await appendMessage(
    conversation.id,
    "assistant",
    received?.transcript ?? (incoming.hasAudio ? UNTRANSCRIBED_AUDIO : incoming.text),
    "human",
    incoming.messageKeyId,
    received?.audioUrl,
    received?.seconds,
    undefined,
    { via: "phone", userId: responsible },
  );
  await prisma.conversation.update({
    where: { tenantId, id: conversation.id },
    data: { needsHuman: false, agentPaused: true, closedAt: null },
  });
  return sent;
}

/** A resposta pelo celular encerra a espera do transbordo: aviso, trilha, etapa do CRM e grupo. */
async function closeHandoffWait(
  { incoming, tenantId }: AcceptedMessage,
  conversation: IncomingConversation,
  responsible: string | null,
  sent: Awaited<ReturnType<typeof appendMessage>>,
): Promise<void> {
  // Alguém da equipe respondeu pelo celular: a espera acabou.
  const repliedAt = sent?.createdAt ?? new Date();
  const wait = await closeHandoffNoticesTimed(tenantId, conversation.id, { status: "assumed", via: "phone", userId: responsible }, repliedAt);
  const closed = wait.closed;
  if (conversation.isTest) return;
  await markHandoffFirstReply(tenantId, conversation.id, repliedAt);
  // Trilha (CRM-11): a resposta que encerrou a espera é a assunção pelo celular.
  if (closed > 0) {
    await recordCrmTrail({
      tenantId, event: "handoff.assumed", actor: { kind: "phone", userId: responsible }, leadId: conversation.leadId,
      meta: { via: "phone", action: "reply", conversationId: conversation.id, waitSeconds: secondsBetween(wait.since, repliedAt) },
    });
  }
  await moveLeadToStage(tenantId, null, "human", "user", { reason: "human_reply", conversationId: conversation.id,
    key: incoming.messageKeyId ?? sent?.id, at: sent?.createdAt });
  // O grupo foi avisado deste transbordo: fica sabendo da resposta e, sem
  // responsável, é perguntado quem foi. Só na resposta que encerrou a espera.
  if (closed > 0) {
    await reflectHandoffInGroup(tenantId, conversation.id, responsible
      ? phoneReplyGroupText.known(await teamMemberName(tenantId, responsible))
      : phoneReplyGroupText.unknown());
  }
}

export async function handleTeamMessage(message: AcceptedMessage): Promise<IncomingWebhookResult> {
  const { incoming, tenantId } = message;
  if (incoming.isGroup) return ok({ ok: true, silent: "fromMe ignorado" });
  if (incoming.isReaction) {
    await handleTeamReaction(message);
    return ok({ ok: true, silent: "reação do atendente" });
  }
  if (await isKnownEcho(tenantId, incoming)) return ok({ ok: true, silent: "fromMe eco" });

  const { conversation } = await getOrCreateConversation(
    tenantId,
    incoming.fromPhone,
    incoming.fromName,
    { originChannel: "manual" },
  );
  const echo = await echoInConversation(tenantId, conversation.id, incoming);
  if (echo) return ok({ ok: true, silent: echo });
  // Depois dos ecos: só o atendente escrevendo pelo próprio celular muda o canal.
  await message.trackChannel(conversation);

  // CRM-09: o número é da clínica e compartilhado, então a mensagem não diz
  // quem digitou. Com responsável na conversa, a resposta é dele; sem, fica
  // "humano não identificado" até alguém se identificar (card ou grupo).
  const responsible = conversation.isTest ? null : conversation.assignedUserId ?? null;
  const sent = await recordPhoneReply(message, conversation, responsible);
  await closeHandoffWait(message, conversation, responsible, sent);
  return ok({ ok: true, silent: "manual pelo whatsapp" });
}
