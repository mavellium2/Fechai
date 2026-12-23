import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAgentOwned, getFollowUpConfig, saveFollowUpConfig } from "@/modules/agents/manage";
import { setActionEnabledCore } from "@/modules/agents/agent-settings";
import {
  MAX_FOLLOWUP_DELAY_MINUTES,
  MAX_FOLLOWUP_MESSAGE_LENGTH,
  MAX_FOLLOWUP_STEPS,
  describeWindow,
  parseFollowUpConfig,
  validateFollowUpConfig,
  windowTimesValid,
  type FollowUpConfig,
} from "@/modules/follow-up/config";
import { recordChange } from "@/modules/audit/log";
import type { Capability, Json } from "../types";
import { asObject, assertOk, assistantMeta } from "./shared";

const stepSchema = z
  .object({
    delayMinutes: z.number().int().min(1).max(MAX_FOLLOWUP_DELAY_MINUTES),
    message: z.string().trim().min(1).max(MAX_FOLLOWUP_MESSAGE_LENGTH),
    ai: z.boolean(),
  })
  .strict();

const sequenceSchema = z
  .object({ enabled: z.boolean(), steps: z.array(stepSchema).max(MAX_FOLLOWUP_STEPS) })
  .partial()
  .strict();

const paramsSchema = z
  .object({
    enabled: z.boolean().describe("Liga ou desliga o follow-up inteiro."),
    window: z
      .object({
        startHour: z.number().int().min(0).max(23),
        endHour: z.number().int().min(1).max(24),
        startMinute: z.number().int().min(1).max(59).optional().describe("Minuto do início (omitido = hora cheia). 19h30 = endHour 19 e endMinute 30."),
        endMinute: z.number().int().min(1).max(59).optional().describe("Minuto do fim (omitido = hora cheia). O fim é exclusivo: 19h30 = última mensagem às 19h29."),
        weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional().describe("Dias da semana (0 = domingo … 6 = sábado). Dias úteis: [1,2,3,4,5]. Omitido = todo dia."),
      })
      .strict()
      .refine((w) => windowTimesValid(w), { message: "O horário de envio precisa terminar depois de começar." })
      .describe("Horas do dia (início inclusive, fim exclusive) e dias da semana em que o follow-up pode sair. \"Horário comercial\" = 8 a 18, dias úteis."),
    noReply: sequenceSchema.describe("Esteira de quem parou de responder."),
    declined: sequenceSchema.describe("Esteira de quem disse que não quer agendar agora."),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: "Informe o que mudar no follow-up." });
type Params = z.infer<typeof paramsSchema>;

async function readEnabled(tenantId: string, agentId: string): Promise<boolean> {
  const action = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId, key: "follow_up" } },
    select: { enabled: true },
  });
  return action?.enabled === true;
}

/** O que o estado guarda além do `enabled`: a mesma forma que a tela salva. */
function configOf(state: { [key: string]: Json }): FollowUpConfig {
  return parseFollowUpConfig({ noReply: state.noReply, declined: state.declined, window: state.window });
}

const fullSequenceSchema = z.object({ enabled: z.boolean(), steps: z.array(stepSchema).max(MAX_FOLLOWUP_STEPS) }).strict();
const fullConfigSchema = z
  .object({
    noReply: fullSequenceSchema,
    declined: fullSequenceSchema,
    window: z.object({ startHour: z.number().int(), endHour: z.number().int(), startMinute: z.number().int().optional(), endMinute: z.number().int().optional(), weekdays: z.array(z.number().int()).optional() }).strict(),
  })
  .passthrough();

/**
 * Config a gravar, SEM o preenchimento do parser: `parseFollowUpConfig` troca
 * esteira sem etapa pelo padrão, o que gravaria mensagens que ninguém pediu.
 */
function strictConfigOf(state: { [key: string]: Json }): FollowUpConfig {
  const parsed = fullConfigSchema.safeParse(state);
  if (!parsed.success) throw new Error("Follow-up inválido. Confira as mensagens e o horário.");
  const { noReply, declined, window } = parsed.data;
  return { noReply, declined, window };
}

/** Esteiras que de fato enviam: função ligada e a esteira ligada. */
function activeSequences(state: { [key: string]: Json }): { noReply: boolean; declined: boolean } {
  const on = state.enabled === true;
  const seq = (v: Json | undefined) => on && asObject(v ?? null).enabled === true;
  return { noReply: seq(state.noReply), declined: seq(state.declined) };
}

export const followUpCapability: Capability<Params> = {
  key: "follow_up",
  label: "Follow-up",
  description:
    "Define se o agente volta a falar com quem parou de responder ou disse que ia pensar, em que horário do dia ele pode enviar e quais mensagens e esperas cada esteira usa.",
  limits: [
    "Define o horário (qualquer hora e minuto, como 8h30 às 19h30) e os dias da semana em que pode enviar (horário comercial: 8h às 18h, segunda a sexta).",
    "Para de enviar quando o contato responde ou marca horário.",
    "Cada esteira tem no máximo 15 mensagens, com espera de 1 minuto a 30 dias.",
  ],
  screen: (agentId) => `/agentes/${agentId}`,
  schema: paramsSchema,
  permission: "agentes:configurar",
  async requires(tenantId, agentId) {
    return (await getAgentOwned(tenantId, agentId)) ? null : "Agente não encontrado.";
  },
  async read(tenantId, agentId) {
    const agent = await getAgentOwned(tenantId, agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const [config, enabled] = await Promise.all([getFollowUpConfig(agentId, tenantId), readEnabled(tenantId, agentId)]);
    return { enabled, ...(config as unknown as { [key: string]: Json }) };
  },
  preview(current, params) {
    const base = asObject(current);
    return {
      ...base,
      ...(params.enabled !== undefined ? { enabled: params.enabled } : {}),
      ...(params.window ? { window: params.window } : {}),
      noReply: { ...asObject(base.noReply ?? null), ...(params.noReply ?? {}) } as Json,
      declined: { ...asObject(base.declined ?? null), ...(params.declined ?? {}) } as Json,
    };
  },
  async write(actor, state) {
    const next = asObject(state);
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    // Mesmo parser e mesma validação da tela de follow-up.
    const config = strictConfigOf(next);
    const invalid = validateFollowUpConfig(config);
    if (invalid) throw new Error(invalid);

    const meta = assistantMeta(actor.userId, "follow_up");
    const before = await getFollowUpConfig(agent.id, actor.tenantId);
    if (JSON.stringify(before) !== JSON.stringify(config)) {
      await saveFollowUpConfig(actor.tenantId, agent.id, config);
      await recordChange({
        event: "agent.updated",
        target: { type: "Agent", id: agent.id, label: agent.name },
        before: { followUp: before },
        after: { followUp: config },
        meta,
        tenantId: actor.tenantId,
      });
    }
    if (typeof next.enabled === "boolean" && next.enabled !== (await readEnabled(actor.tenantId, agent.id))) {
      assertOk(await setActionEnabledCore(actor.tenantId, agent, "follow_up", next.enabled, meta));
    }
  },
  summarize(before, after) {
    const b = asObject(before);
    const a = asObject(after);
    const parts: string[] = [];
    if (b.enabled !== a.enabled) parts.push(a.enabled ? "liga o follow-up" : "desliga o follow-up");
    const bw = configOf(b).window;
    const aw = configOf(a).window;
    if (describeWindow(bw) !== describeWindow(aw)) {
      parts.push(`envia das ${describeWindow(aw)} (hoje: das ${describeWindow(bw)})`);
    }
    if (JSON.stringify(b.noReply) !== JSON.stringify(a.noReply)) parts.push("muda a esteira de quem parou de responder");
    if (JSON.stringify(b.declined) !== JSON.stringify(a.declined)) parts.push("muda a esteira de quem não quer agendar agora");
    return parts.length ? `Follow-up: ${parts.join("; ")}` : "Follow-up sem mudança";
  },
  sendsToContacts(before, after) {
    const b = activeSequences(asObject(before));
    const a = activeSequences(asObject(after));
    return (!b.noReply && a.noReply) || (!b.declined && a.declined);
  },
};
