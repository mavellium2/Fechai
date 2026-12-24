import { prisma } from "@/lib/prisma";
import { claimHolidayGreeting, activeHolidaySeason } from "@/modules/broadcasts/holiday-claims";
import { holidayPhrase, shouldAddHolidayPhrase } from "@/modules/broadcasts/holiday-phrase";
import type { AgentTurnInput } from "./turn-types";

export type HolidayPhraseArgs = {
  input: Pick<AgentTurnInput, "tenantId" | "conversationId" | "leadId" | "userMessage" | "dryRunScheduling">;
  reply: string;
  toolsUsed: string[];
  /** A agenda confirmou um agendamento ou uma troca neste turno. */
  appointmentConfirmedThisTurn: boolean;
  now?: Date;
};

/**
 * Acrescenta a frase da data comemorativa, em parágrafo próprio, à resposta do agente.
 * Texto fixo, sem IA, na mesma mensagem: não gera mensagem extra nem follow-up.
 * A reserva (uma vez por pessoa) vem antes do envio. Qualquer falha devolve a resposta original.
 */
export async function maybeAppendHolidayPhrase(args: HolidayPhraseArgs): Promise<string> {
  const { input, reply, toolsUsed, appointmentConfirmedThisTurn } = args;
  if (input.dryRunScheduling) return reply;
  try {
    const { tenantId, conversationId, leadId } = input;
    const season = await activeHolidaySeason(tenantId, args.now ?? new Date());
    if (!season) return reply;
    const conversation = await prisma.conversation.findFirst({
      where: { tenantId, id: conversationId },
      select: { isTest: true, agentPaused: true, needsHuman: true, followUpReason: true, lead: { select: { optOutAt: true } } },
    });
    if (!conversation || conversation.isTest) return reply;
    const priorAssistantReplies = await prisma.message.count({
      where: { conversationId, conversation: { tenantId }, role: "assistant" },
    });
    const add = shouldAddHolidayPhrase({
      userMessage: input.userMessage,
      priorAssistantReplies,
      appointmentConfirmedThisTurn,
      toolsUsed,
      humanHandling: conversation.agentPaused,
      needsHuman: conversation.needsHuman,
      optedOut: Boolean(conversation.lead?.optOutAt),
      stopRequested: conversation.followUpReason === "stop",
    });
    if (!add) return reply;
    const claimed = await claimHolidayGreeting({
      tenantId, conversationId, leadId, holidayKey: season.holiday.key, year: season.year, via: "agent",
    });
    if (!claimed) return reply;
    return `${reply.trimEnd()}\n\n${holidayPhrase(season.holiday)}`;
  } catch {
    console.error("[holiday-phrase] frase não acrescentada");
    return reply;
  }
}
