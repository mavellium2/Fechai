import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAgentOwned } from "@/modules/agents/manage";
import { recordChange } from "@/modules/audit/log";
import {
  DEFAULT_REMINDER_MINUTES,
  DEFAULT_REMINDER_TEMPLATE,
  isValidReminderSendTime,
  validateReminders,
  type ReminderRule,
} from "@/modules/scheduling/config";
import { getScheduleConfig, saveScheduleConfig } from "@/modules/scheduling/repository";
import type { Capability } from "../types";
import { asObject, assistantMeta } from "./shared";

const MAX_TEMPLATE = 500;

const paramsSchema = z
  .object({
    enabled: z.boolean().describe("Liga ou desliga o lembrete de um dia antes."),
    template: z.string().trim().min(1).max(MAX_TEMPLATE).describe("Texto do lembrete. Aceita {{nome}}, {{data}}, {{hora}} e {{local}}."),
    sendTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use o formato HH:MM.").describe("Horário do dia anterior em que o lembrete sai (dentro do horário de atendimento)."),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: "Informe o que mudar no lembrete." });
type Params = z.infer<typeof paramsSchema>;

async function readEnabled(tenantId: string, agentId: string): Promise<boolean> {
  const action = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId, key: "schedule_meeting" } },
    select: { enabled: true },
  });
  return action?.enabled === true;
}

/** O lembrete "de um dia antes" da lista (a mesma lista que a tela de agenda edita). */
const isDayBefore = (rule: ReminderRule) => rule.minutesBefore === DEFAULT_REMINDER_MINUTES;

/**
 * Lembrete de consulta do roteiro de entrada: usa o MESMO núcleo do lembrete da
 * agenda (`reminders` da ação `schedule_meeting`: um dia antes, `sendTime`,
 * texto por template, para quando a pessoa responde). Só mexe no lembrete de um
 * dia antes; os demais da lista ficam como estão.
 */
export const reminderCapability: Capability<Params> = {
  key: "reminder",
  label: "Lembrete de um dia antes",
  description:
    "Liga o lembrete que o agente envia um dia antes do horário marcado (consulta, visita ou horário), só no horário de atendimento, e para se a pessoa responder. Define o texto e a hora do envio.",
  limits: [
    "Só funciona com horários marcados que o sistema conhece: precisa da agenda.",
    "Mexe só no lembrete de um dia antes. Outros lembretes e a agenda ficam como estão.",
    "Não liga a agenda do agente.",
  ],
  screen: (agentId) => `/agentes/${agentId}`,
  schema: paramsSchema,
  permission: "agentes:configurar",
  async requires(tenantId, agentId) {
    if (!(await getAgentOwned(tenantId, agentId))) return "Agente não encontrado.";
    return (await readEnabled(tenantId, agentId))
      ? null
      : "Precisa da agenda: o lembrete depende de o sistema conhecer os horários marcados. Conecte sua agenda ou cadastre os horários no painel.";
  },
  async read(tenantId, agentId) {
    const agent = await getAgentOwned(tenantId, agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const config = await getScheduleConfig(agentId, tenantId);
    const rule = config.reminders.find(isDayBefore);
    return {
      enabled: config.reminderEnabled === true && !!rule,
      template: rule?.template ?? DEFAULT_REMINDER_TEMPLATE,
      sendTime: rule?.sendTime ?? null,
    };
  },
  preview: (current, params) => ({ ...asObject(current), ...params }),
  async write(actor, state) {
    const next = asObject(state);
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const template = typeof next.template === "string" && next.template.trim() ? next.template.trim().slice(0, MAX_TEMPLATE) : DEFAULT_REMINDER_TEMPLATE;
    const sendTime = isValidReminderSendTime(next.sendTime, DEFAULT_REMINDER_MINUTES) ? next.sendTime : undefined;
    const before = await getScheduleConfig(agent.id, actor.tenantId);
    const rule: ReminderRule = { minutesBefore: DEFAULT_REMINDER_MINUTES, template, ...(sendTime ? { sendTime } : {}) };
    const others = before.reminders.filter((r) => !isDayBefore(r));
    const reminders = [rule, ...others].sort((a, b) => b.minutesBefore - a.minutesBefore);
    const invalid = validateReminders(reminders);
    if (invalid) throw new Error(invalid);
    const enabled = next.enabled === true;
    const config = { ...before, reminderEnabled: enabled, reminders };
    if (JSON.stringify(before) !== JSON.stringify(config)) {
      await saveScheduleConfig(actor.tenantId, agent.id, config);
      await recordChange({
        event: "agent.updated",
        target: { type: "Agent", id: agent.id, label: agent.name },
        before: { reminder: { enabled: before.reminderEnabled, reminders: before.reminders } },
        after: { reminder: { enabled: config.reminderEnabled, reminders } },
        meta: assistantMeta(actor.userId, "reminder"),
        tenantId: actor.tenantId,
      });
    }
  },
  summarize(before, after) {
    const b = asObject(before);
    const a = asObject(after);
    const parts: string[] = [];
    if (b.enabled !== a.enabled) parts.push(a.enabled ? "liga o lembrete de um dia antes" : "desliga o lembrete de um dia antes");
    if (b.sendTime !== a.sendTime && a.sendTime) parts.push(`envia às ${String(a.sendTime)}`);
    if (b.template !== a.template) parts.push("muda o texto do lembrete");
    return parts.length ? `Lembrete: ${parts.join("; ")}` : "Lembrete sem mudança";
  },
  sendsToContacts(before, after) {
    return asObject(before).enabled !== true && asObject(after).enabled === true;
  },
};
