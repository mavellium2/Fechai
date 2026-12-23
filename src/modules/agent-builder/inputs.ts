import type { AgentBrief } from "@/modules/agent-brief/types";
import type { Niche } from "@/modules/agent-profile/fields";
import type { BusinessFacts } from "@/modules/business-profile/types";
import { factsExistence, factsForReviewer } from "./facts-text";
import { cleanOwnerText, looksLikeInjection, wrapTag } from "./sanitize";
import { nicheKnowledge } from "./niches";
import type { ReviewProblem } from "./types";

/** O que a construtora lê, tudo em tags e limpo de `<`/`>`. Texto do dono é dado, nunca ordem. */
export type AgentIdentity = { name: string; businessName: string; ramo: string; toneText: string };

const usable = <T>(field: { value: T | null; state: string } | undefined): T | null =>
  field && field.value != null && field.state !== "vazio" && field.state !== "pulado" ? field.value : null;

/** Item do dono em uma linha; se tentar dar ordem às regras, sai e vira alerta. */
function safe(text: string | undefined, where: string, alerts: string[]): string {
  if (!text) return "";
  if (looksLikeInjection(text)) {
    alerts.push(`Texto do dono em "${where}" tentou alterar regras do sistema e não foi enviado à construtora.`);
    return "";
  }
  return cleanOwnerText(text).slice(0, 500);
}

/** Ficha do agente em linhas. Alertas de injeção vão para `alerts`. */
export function fichaText(brief: AgentBrief, identity: AgentIdentity, alerts: string[]): string {
  const list = (items: string[] | null, where: string) => (items ?? []).map((item) => safe(item, where, alerts)).filter(Boolean).join("; ");
  const audience = usable(brief.audience);
  const handoff = usable(brief.handoff);
  const knowledge = usable(brief.knowledge);
  const lines = [
    `Função: ${usable(brief.role) ?? "não definida"}`,
    `O que o dono disse sobre a função: ${safe(usable(brief.roleText) ?? "", "função", alerts)}`,
    `Público: ${audience ? `${audience.kind}${audience.text ? ` (${safe(audience.text, "público", alerts)})` : ""}` : "não definido"}`,
    `Tarefas: ${list(usable(brief.tasks), "tarefas")}`,
    `Agendamento: ${usable(brief.schedulingMode) ?? "não definido"}`,
    `Regra de preço: ${usable(brief.pricePolicy) ?? "não definida"}`,
    `O que perguntar: ${list(usable(brief.ask), "o que perguntar")}`,
    `Quando chamar a equipe: ${list(handoff?.triggers ?? null, "quando chamar a equipe")}`,
    `Quem chamar: ${safe(handoff?.who, "quem chamar", alerts)}`,
    `Horário do agente: ${usable(brief.agentHours) ?? "não definido"}`,
    `O agente sabe: ${safe(knowledge?.know, "o que o agente sabe", alerts)}`,
    `O agente nunca: ${safe(knowledge?.never, "o que o agente nunca faz", alerts)}`,
    `Nome do agente: ${safe(identity.name, "nome", alerts)}`,
    `Tom: ${usable(brief.tone) ?? (safe(identity.toneText, "tom", alerts) || "não definido")}`,
  ];
  return lines.join("\n");
}

export type BuilderMessageInput = {
  brief: AgentBrief;
  identity: AgentIdentity;
  niche: Niche;
  facts: BusinessFacts;
  limits: string;
  corrections: string[];
  problems: ReviewProblem[];
};

/** Mensagem do usuário para a construtora. Devolve também os alertas de injeção. */
export function builderMessage(input: BuilderMessageInput): { text: string; alerts: string[] } {
  const alerts: string[] = [];
  const knowledge = nicheKnowledge(input.niche);
  const profile = [
    `Nicho: ${input.niche}`,
    `Nome do negócio: ${safe(input.identity.businessName, "nome do negócio", alerts)}`,
    input.identity.ramo ? `Ramo: ${safe(input.identity.ramo, "ramo", alerts)}` : "",
    factsExistence(input.facts),
  ].filter(Boolean).join("\n");
  const corrections = input.corrections.map((item) => safe(item, "correções", alerts)).filter(Boolean);
  const parts = [
    wrapTag("ficha_do_agente", fichaText(input.brief, input.identity, alerts)),
    wrapTag("perfil_do_negocio", profile),
    wrapTag("base_do_nicho", knowledge?.text ?? "(sem base pronta para este ramo)"),
    wrapTag("correcoes_do_dono", corrections.join("\n") || "(nenhuma)"),
    wrapTag("limites_do_agente", input.limits),
  ];
  if (input.problems.length) {
    const list = input.problems.map((p) => `- ${p.camada}: ${p.motivo} ${p.correcao}`.trim()).join("\n");
    parts.push(`A revisão anterior reprovou o seu texto. Corrija estes pontos e entregue o JSON completo de novo:\n${wrapTag("problemas_a_corrigir", list)}`);
  }
  return { text: parts.join("\n\n"), alerts };
}

/** A revisora vê só o resultado: o prompt montado e os fatos para conferir. */
export function reviewerMessage(prompt: string, facts: BusinessFacts): string {
  return [wrapTag("prompt_completo", prompt), wrapTag("fatos_da_empresa", factsForReviewer(facts))].join("\n\n");
}
