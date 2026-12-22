/**
 * Quantos agentes a necessidade pede. Quem decide é esta regra, não a IA: no
 * Fechai a conversa vai para o agente da unidade, da campanha ou o principal,
 * então várias tarefas são habilidades de um agente só, e agente novo só existe
 * quando há uma entrada separada. Importável por client component.
 */
import type { ProfileValues } from "./fields";

const EXTRA_AGENTS: Record<string, { name: string; reason: string }> = {
  unidade: { name: "Agente da outra unidade", reason: "Cada unidade com número próprio tem seu endereço, horário e agenda." },
  campanha: { name: "Agente de campanha", reason: "Quem chega por essa campanha precisa de um atendimento diferente." },
  outro_publico: { name: "Agente do outro público", reason: "Outro público pede outro jeito de falar e outras informações." },
};

export type AgentPlan = {
  agents: { name: string; reason: string }[];
  /** Quantos passam do limite do plano atual; 0 = cabe. */
  overLimit: number;
};

/** Nulo enquanto não se sabe o que o agente faz e se há atendimentos separados. */
export function agentPlan(values: ProfileValues, limit: number): AgentPlan | null {
  const tasks = values.tasks as string[] | undefined;
  const separations = values.separations as string[] | undefined;
  if (!tasks?.length || !separations?.length) return null;

  // O que não está na lista veio escrito pelo cliente: também é um atendimento à parte.
  const extra = separations
    .filter((key) => key !== "nenhuma")
    .map((key) => EXTRA_AGENTS[key] ?? { name: `Agente separado: ${key}`, reason: "Você pediu que esse atendimento fique à parte." });
  const main = !extra.length && tasks.length > 1 ? "Faz todas as tarefas no mesmo número." : "Cuida do atendimento no seu número.";
  const agents = [{ name: "Agente principal", reason: main }, ...extra];
  return { agents, overLimit: Math.max(0, agents.length - limit) };
}

export const agentCountLabel = (plan: AgentPlan) => (plan.agents.length === 1 ? "1 agente" : `${plan.agents.length} agentes`);
