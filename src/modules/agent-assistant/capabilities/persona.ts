import { z } from "zod";
import { getAgentOwned } from "@/modules/agents/manage";
import { latestVersion } from "@/modules/agent-builder/store";
import {
  PERSONA_ANSWER_KEYS,
  answersFromDraft,
  applyPersonaAnswers,
  personaChangesSchema,
} from "@/modules/agent-engine/persona-apply";
import { PERSONA_FIELDS, composeSystemPrompt, type PersonaAnswers } from "@/modules/agent-engine/persona";
import type { Capability, Json } from "../types";
import { asObject, assistantMeta } from "./shared";

const paramsSchema = personaChangesSchema.refine((p) => Object.keys(p).length > 0, {
  message: "Informe o que mudar na persona.",
});
type Params = z.infer<typeof paramsSchema>;

const LABELS = Object.fromEntries(PERSONA_FIELDS.map((f) => [f.name, f.label])) as Record<keyof PersonaAnswers, string>;

/**
 * `applyPersonaAnswers` RECOMPÕE o `systemPrompt` inteiro a partir das oito
 * respostas (`composeSystemPrompt`). Um ajuste feito direto no prompt (importação
 * de pacote, reversão de auditoria, edição do admin) some ao gravar qualquer
 * campo. `promptEditedByHand` compara o prompt salvo com o que a persona
 * geraria: se diferem, a mudança vai sobrescrever esse ajuste.
 */
function handEditWarning(before: Json, after: Json): string | null {
  const b = asObject(before);
  const a = asObject(after);
  const changes = PERSONA_ANSWER_KEYS.some((key) => b[key] !== a[key]);
  return changes && b.promptEditedByHand === true
    ? "Entendo que o prompt foi editado à mão e será refeito a partir da persona, perdendo esse ajuste."
    : null;
}

export const personaCapability: Capability<Params> = {
  key: "persona",
  label: "Tom e regras de conversa",
  description:
    "Muda como o agente se apresenta e conversa: nome, negócio, segmento, tom de voz, estilo de escrita, o que oferecer, o que evitar e o objetivo da conversa.",
  limits: [
    "Muda só o campo pedido. Não refaz a ficha inteira.",
    "Não muda comportamentos do sistema, como o horário do follow-up.",
    "Não edita o texto do prompt diretamente nem a base de conhecimento.",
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
    const answers = answersFromDraft(agent.personaDraft);
    // Agente construído em camadas: o prompt de referência é o da versão vigente,
    // não o composto pela persona (que nunca bateria e avisaria sempre).
    const built = await latestVersion(tenantId, agentId);
    const reference = built ? built.prompt : composeSystemPrompt(answers);
    const edited = agent.systemPrompt !== reference;
    return {
      ...answers,
      promptEditedByHand: edited,
      ...(edited ? { handEditedPrompt: agent.systemPrompt } : {}),
    };
  },
  preview: (current, params) => ({ ...asObject(current), ...params }),
  async write(actor, state) {
    const next = asObject(state);
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const current = answersFromDraft(agent.personaDraft);
    // Só o que mudou: o que a pessoa não pediu nem passa pelo núcleo.
    const changed: Partial<PersonaAnswers> = {};
    for (const key of PERSONA_ANSWER_KEYS) {
      const value = next[key];
      if (typeof value === "string" && value !== current[key]) changed[key] = value;
    }
    if (Object.keys(changed).length === 0) return;
    const checked = personaChangesSchema.safeParse(changed);
    if (!checked.success) throw new Error(checked.error.issues[0]?.message ?? "Persona inválida.");
    const result = await applyPersonaAnswers(actor.tenantId, actor.agentId, checked.data, null, {
      meta: assistantMeta(actor.userId, "persona"),
    });
    if (!result.ok) throw new Error("Agente não encontrado.");
  },
  summarize(before, after) {
    const b = asObject(before);
    const a = asObject(after);
    const changed = PERSONA_ANSWER_KEYS.filter((key) => b[key] !== a[key]).map((key) => LABELS[key].toLowerCase());
    const base = changed.length ? `Muda ${changed.join(", ")} da persona` : "Persona sem mudança";
    return base + (handEditWarning(before, after) ? ". Atenção: o prompt foi editado à mão" : "");
  },
  overwritesHandEdit: handEditWarning,
};

