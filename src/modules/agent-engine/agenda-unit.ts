import { agendaUnitOfContact } from "@/modules/scheduling/repository";
import type { AgendaUnit } from "@/modules/units/units";
import type { ToolContext } from "./tools";

/**
 * A agenda da unidade da conversa (SEG-07): a cadeira e a clínica do Clinicorp
 * da unidade do número em que o contato escreveu. Resolvida uma vez por turno e
 * guardada no contexto. `undefined` = conta com uma unidade só, a agenda
 * inteira como antes das unidades.
 *
 * Arquivo próprio para `tools.ts` e `scheduling-tools.ts` usarem sem um
 * importar o outro em tempo de execução.
 */
export async function conversationAgendaUnit(
  ctx: Pick<ToolContext, "tenantId"> & Partial<Pick<ToolContext, "conversationId" | "unit">>,
): Promise<AgendaUnit | undefined> {
  if (ctx.unit === undefined) ctx.unit = (await agendaUnitOfContact(ctx.tenantId, { conversationId: ctx.conversationId })) ?? null;
  return ctx.unit ?? undefined;
}
