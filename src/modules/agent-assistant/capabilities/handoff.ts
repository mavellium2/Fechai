import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAgentOwned } from "@/modules/agents/manage";
import { getHandoffConfig, saveHandoffConfig } from "@/modules/crm/handoff";
import { handoffConfigSchema } from "@/modules/crm/handoff-form";
import { MAX_GROUP_REASON } from "@/modules/crm/handoff-config";
import { setActionEnabledCore } from "@/modules/agents/agent-settings";
import { recordChange } from "@/modules/audit/log";
import type { Capability } from "../types";
import { asObject, assertOk, assistantMeta } from "./shared";

const paramsSchema = z
  .object({
    enabled: z.boolean().describe("Liga ou desliga a transferência para a equipe."),
    notifyGroup: z.boolean().describe("Avisar a equipe em um grupo do WhatsApp."),
    groupId: z.string().trim().max(120).describe("ID do grupo do WhatsApp. Só vale se escolhido nas telas."),
    groupReason: z.string().trim().max(MAX_GROUP_REASON).describe("Quando o agente deve chamar a equipe."),
    whileWaiting: z.enum(["continue", "pause"]).describe("O que a IA faz enquanto espera a equipe."),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: "Informe o que mudar na transferência." });
type Params = z.infer<typeof paramsSchema>;

async function readEnabled(tenantId: string, agentId: string): Promise<boolean> {
  const action = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId, key: "handoff_human" } },
    select: { enabled: true },
  });
  return action?.enabled === true;
}

export const handoffCapability: Capability<Params> = {
  key: "handoff_human",
  label: "Chamar a equipe",
  description:
    "Define quando o agente passa a conversa para uma pessoa da equipe, se avisa a equipe em um grupo do WhatsApp e se a IA para de responder enquanto espera.",
  limits: [
    "O grupo de aviso só pode ser um grupo do número conectado por QR code. O assistente não inventa o ID do grupo.",
    "Não escolhe quem da equipe assume a conversa.",
    "Ligar a função conta no limite de ações do plano.",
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
    const [config, enabled] = await Promise.all([getHandoffConfig(agentId, tenantId), readEnabled(tenantId, agentId)]);
    return { enabled, ...config };
  },
  preview(current, params) {
    const base = asObject(current);
    // O nome guardado era do grupo antigo: com outro grupo ele deixa de valer.
    const groupChanged = params.groupId !== undefined && params.groupId !== base.groupId;
    return { ...base, ...params, ...(groupChanged ? { groupName: null } : {}) };
  },
  async write(actor, state) {
    const next = asObject(state);
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    // Mesmo validador do formulário da tela (inclui "grupo obrigatório se avisar").
    const parsed = handoffConfigSchema.safeParse({
      notifyGroup: next.notifyGroup === true ? "on" : "",
      groupId: typeof next.groupId === "string" ? next.groupId : "",
      groupName: typeof next.groupName === "string" ? next.groupName : "",
      groupReason: typeof next.groupReason === "string" ? next.groupReason : "",
      whileWaiting: next.whileWaiting,
    });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Transferência inválida.");

    const before = await getHandoffConfig(agent.id, actor.tenantId);
    const meta = assistantMeta(actor.userId, "handoff_human");
    if (JSON.stringify(before) !== JSON.stringify(parsed.data)) {
      await saveHandoffConfig(actor.tenantId, agent.id, parsed.data);
      await recordChange({
        event: "agent.updated",
        target: { type: "Agent", id: agent.id, label: agent.name },
        before: { handoff: before },
        after: { handoff: parsed.data },
        meta,
        tenantId: actor.tenantId,
      });
    }
    if (typeof next.enabled === "boolean" && next.enabled !== (await readEnabled(actor.tenantId, agent.id))) {
      assertOk(await setActionEnabledCore(actor.tenantId, agent, "handoff_human", next.enabled, meta));
    }
  },
  summarize(before, after) {
    const b = asObject(before);
    const a = asObject(after);
    const parts: string[] = [];
    if (b.enabled !== a.enabled) parts.push(a.enabled ? "liga a transferência para a equipe" : "desliga a transferência para a equipe");
    if (b.notifyGroup !== a.notifyGroup || b.groupId !== a.groupId) {
      parts.push(a.notifyGroup ? "avisa a equipe no grupo" : "não avisa mais o grupo");
    }
    if (b.groupReason !== a.groupReason) parts.push("muda quando chamar a equipe");
    if (b.whileWaiting !== a.whileWaiting) {
      parts.push(a.whileWaiting === "pause" ? "a IA para de responder enquanto espera a equipe" : "a IA continua respondendo enquanto espera a equipe");
    }
    return parts.length ? `Chamar a equipe: ${parts.join("; ")}` : "Transferência sem mudança";
  },
};
