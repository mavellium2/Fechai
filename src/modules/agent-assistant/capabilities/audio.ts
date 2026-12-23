import { z } from "zod";
import { getAgentOwned } from "@/modules/agents/manage";
import { setAgentBehaviorCore } from "@/modules/agents/agent-settings";
import type { Capability } from "../types";
import { asObject, assertOk, assistantMeta } from "./shared";

const paramsSchema = z
  .object({
    listenAudio: z.boolean().describe("Entender as mensagens de voz do cliente."),
    speakReplies: z.boolean().describe("Responder em áudio, na voz gravada, quando o cliente mandou áudio."),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: "Informe o que mudar no áudio." });
type Params = z.infer<typeof paramsSchema>;

const FIELDS = ["listenAudio", "speakReplies"] as const;

export const audioCapability: Capability<Params> = {
  key: "audio",
  label: "Áudio",
  description: "Define se o agente entende mensagens de voz e se responde em áudio, na voz gravada pelo dono da conta.",
  limits: [
    "Só responde em áudio quando o cliente mandou áudio. Mandar áudio sem o cliente ter mandado ainda não existe.",
    "Para responder em áudio é preciso ter a voz do agente gravada. O assistente não grava a voz.",
    "Não troca a voz nem o jeito de falar.",
  ],
  screen: (agentId) => `/agentes/${agentId}`,
  schema: paramsSchema,
  permission: "agentes:configurar",
  // `speakReplies` sem voz é recusado na gravação (mesma regra da tela); aqui a
  // função não fica toda indisponível, porque "ouvir áudio" não depende de voz.
  async requires(tenantId, agentId) {
    return (await getAgentOwned(tenantId, agentId)) ? null : "Agente não encontrado.";
  },
  async read(tenantId, agentId) {
    const agent = await getAgentOwned(tenantId, agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    return {
      listenAudio: agent.listenAudio,
      speakReplies: agent.speakReplies,
      voiceRecorded: Boolean(agent.voiceId),
    };
  },
  preview: (current, params) => ({ ...asObject(current), ...params }),
  async write(actor, state) {
    const next = asObject(state);
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    for (const field of FIELDS) {
      const value = next[field];
      if (typeof value !== "boolean") throw new Error("Estado inválido para o áudio.");
      if (agent[field] === value) continue;
      assertOk(await setAgentBehaviorCore(actor.tenantId, agent, field, value, assistantMeta(actor.userId, "audio")));
    }
  },
  summarize(before, after) {
    const b = asObject(before);
    const a = asObject(after);
    const parts: string[] = [];
    if (b.listenAudio !== a.listenAudio) parts.push(a.listenAudio ? "passa a entender áudios" : "deixa de entender áudios");
    if (b.speakReplies !== a.speakReplies) parts.push(a.speakReplies ? "responde em áudio" : "deixa de responder em áudio");
    return parts.length ? `Agente ${parts.join(" e ")}` : "Áudio sem mudança";
  },
  sendsToContacts: (before, after) => asObject(before).speakReplies !== true && asObject(after).speakReplies === true,
};
