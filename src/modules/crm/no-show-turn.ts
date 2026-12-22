import { prisma } from "@/lib/prisma";
import { activeCrm } from "./lead-scope";
import { recoveryConfig, noShowReasons } from "./no-show-config";

export const reasonTool = {
  name: "record_absence_reason",
  description: "Registre apenas o motivo da falta que o contato informou explicitamente nesta resposta. Não deduza. Use Outro se necessário.",
  parameters: { type: "object", properties: { reason: { type: "string", enum: [...noShowReasons] } }, required: ["reason"] },
};

export async function recoveryTurn(tenantId: string, leadId: string, conversationId: string, raw: unknown) {
  const config = recoveryConfig(raw);
  if (!config.enabled || !config.since) return null;
  const sent = await prisma.reminderDispatch.findFirst({
    where: { tenantId, conversationId, sourceKey: { startsWith: "no-show:" }, state: "sent",
      tenant: activeCrm, acceptedAt: { gte: new Date(Math.max(Date.parse(config.since), Date.now() - 7 * 86400000)) },
      OR: [{ deliveryStatus: null }, { deliveryStatus: { not: "failed" } }] },
    orderBy: { acceptedAt: "desc" }, select: { sourceKey: true, startsAt: true },
  });
  if (!sent) return null;
  const missed = await prisma.appointment.findFirst({
    where: { tenantId, leadId, id: sent.sourceKey.slice(8), startsAt: sent.startsAt,
      attendance: "no_show", status: "scheduled",
      lead: { tenantId, isTest: false, optOutAt: null, appointments: {
        none: { tenantId, status: { in: ["scheduled", "done"] }, startsAt: { gt: sent.startsAt } },
      } } },
    select: { id: true, noShowReason: true },
  });
  if (!missed) return null;
  const reason = noShowReasons.find(value => value === missed.noShowReason);
  return {
    id: missed.id, record: config.ask && !reason,
    prompt: [
      "Houve contato recente após uma falta. Só aplique estas orientações se a pessoa estiver respondendo sobre essa consulta.",
      reason ? "Motivo já registrado: " + reason : config.ask
        ? "Se a pessoa explicar o motivo, use record_absence_reason. Não insista se ela preferir não contar." : "",
      "Se esqueceu, sugira um lembrete. Se mencionou custo, explique somente condições de parcelamento autorizadas pela clínica. Respeite desistências.",
      config.offer ? "Ofereça novo horário. Use a agenda para criar uma NOVA consulta apenas se a pessoa confirmar explicitamente data e horário. Preserve a falta anterior. Sem habilidade de agenda, encaminhe para a equipe." : "Não ofereça reagendamento por iniciativa própria.",
    ].join(" "),
  };
}
