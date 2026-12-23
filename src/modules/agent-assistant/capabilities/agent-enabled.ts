import { z } from "zod";
import { getAgentOwned } from "@/modules/agents/manage";
import { setAgentEnabledCore } from "@/modules/agents/agent-settings";
import type { Capability } from "../types";
import { asObject, assertOk, assistantMeta } from "./shared";

const paramsSchema = z.object({ enabled: z.boolean() }).strict();
type Params = z.infer<typeof paramsSchema>;

export const agentEnabledCapability: Capability<Params> = {
  key: "agent_enabled",
  label: "Ligar e desligar o agente",
  description: "Liga ou desliga o agente. Desligado, ele para de responder aos clientes, sem perder nada do que foi configurado.",
  limits: [
    "Não apaga o agente nem as conversas.",
    "O chat de teste continua respondendo mesmo com o agente desligado.",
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
    return { enabled: agent.enabled };
  },
  preview: (current, params) => ({ ...asObject(current), enabled: params.enabled }),
  async write(actor, state) {
    const enabled = asObject(state).enabled;
    if (typeof enabled !== "boolean") throw new Error("Estado inválido para ligar ou desligar o agente.");
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    if (agent.enabled === enabled) return;
    assertOk(await setAgentEnabledCore(actor.tenantId, agent, enabled, assistantMeta(actor.userId, "agent_enabled")));
  },
  summarize: (_before, after) =>
    asObject(after).enabled ? "Agente volta a responder aos clientes" : "Agente para de responder aos clientes",
  sendsToContacts: (before, after) => asObject(before).enabled !== true && asObject(after).enabled === true,
};
