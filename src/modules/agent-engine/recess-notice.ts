import { prisma } from "@/lib/prisma";
import { parseLocalDateTime } from "@/lib/time";
import type { TurnContext } from "./turn-context";
import type { AgentTurn, AgentTurnInput } from "./turn-types";

/** Põe o aviso do recesso antes da primeira resposta do período. Nas seguintes, só a resposta. */
export async function withRecessNotice(
  { tenantId, conversationId, simulationDate }: AgentTurnInput,
  { recess, timezone }: Pick<TurnContext, "recess" | "timezone">,
  reply: string,
): Promise<Pick<AgentTurn, "reply" | "recessTemplate">> {
  const item = recess.current;
  if (!item?.message) return { reply };
  const prefix = item.message + "\n\n";
  // No Postgres, startsWith usa LIKE. Trate %, _ e barra como texto do aviso.
  const alreadySent = await prisma.message.findFirst({
    where: {
      conversationId, conversation: { tenantId }, role: "assistant", sentBy: "agent",
      // A conversa datada é exclusiva daquele dia. As mensagens têm a data real da gravação.
      ...(!simulationDate && { createdAt: { gte: parseLocalDateTime(item.start, "00:00", timezone)! } }),
      OR: [{ content: item.message }, { content: { startsWith: prefix.replace(/[\\%_]/g, "\\$&") } }],
    },
    select: { id: true },
  });
  const recessTemplate = alreadySent ? undefined : item.template;
  const answer = reply.startsWith(prefix) ? reply.slice(prefix.length).trim() : reply;
  if (!answer || answer === item.message) return { reply: item.message, recessTemplate };
  return { reply: alreadySent ? answer : prefix + answer, recessTemplate };
}
