import type { Niche } from "@/modules/agent-profile/fields";
import { taskSchedules, taskTalksPrice } from "./constants";
import type { AgentBrief, AgentFunction, BriefField, QuestionCode } from "./types";

/** Regras puras do roteiro, sem banco: tabela "Quais perguntas cada função usa" e o que conta como respondido. */

const ALWAYS: QuestionCode[] = ["B1", "B2", "B3", "B7", "B8", "B10"];

/** B4, B5, B6, B9 por função. `if_tasks` = depende das tarefas (checado em `effectiveQuestions`). */
const BY_FUNCTION: Record<AgentFunction, Record<"B4" | "B5" | "B6" | "B9", boolean | "if_tasks">> = {
  atender_agendar: { B4: true, B5: true, B6: true, B9: true },
  confirmar_horarios: { B4: true, B5: false, B6: false, B9: false },
  retomar: { B4: false, B5: true, B6: false, B9: false },
  qualificar: { B4: false, B5: true, B6: true, B9: true },
  curriculos: { B4: false, B5: false, B6: true, B9: true },
  campanha: { B4: "if_tasks", B5: true, B6: true, B9: true },
  outra: { B4: "if_tasks", B5: "if_tasks", B6: true, B9: true },
};

const ORDER: QuestionCode[] = ["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9", "B10"];

/** Perguntas da função na ordem B1..B10. As que dependem das tarefas ficam de fora (ver `effectiveQuestions`). Sem função, só a B1. */
export function applicableQuestions(role: AgentFunction | null, niche: Niche): QuestionCode[] {
  void niche; // a tabela de funções não muda por nicho; o parâmetro mantém o contrato
  if (!role) return ["B1"];
  const row = BY_FUNCTION[role];
  const chosen = new Set<QuestionCode>(ALWAYS);
  for (const code of ["B4", "B5", "B6", "B9"] as const) if (row[code] === true) chosen.add(code);
  return ORDER.filter((code) => chosen.has(code));
}

/** `applicableQuestions` mais B4 e B5 quando as tarefas de campanha ou "outra coisa" pedem. */
export function effectiveQuestions(role: AgentFunction | null, tasks: readonly string[], niche: Niche): QuestionCode[] {
  const base = applicableQuestions(role, niche);
  if (!role) return base;
  const row = BY_FUNCTION[role];
  const extra: QuestionCode[] = [];
  if (row.B4 === "if_tasks" && tasks.some((task) => taskSchedules(task, niche))) extra.push("B4");
  if (row.B5 === "if_tasks" && tasks.some(taskTalksPrice)) extra.push("B5");
  return ORDER.filter((code) => base.includes(code) || extra.includes(code));
}

export const FIELD_OF: Record<QuestionCode, keyof AgentBrief> = {
  B1: "role", B2: "audience", B3: "tasks", B4: "schedulingMode", B5: "pricePolicy",
  B6: "ask", B7: "handoff", B8: "agentHours", B9: "knowledge", B10: "agentName",
};

export const emptyField = <T>(now: string): BriefField<T> => ({ value: null, state: "vazio", origin: "dono", updatedAt: now });

export function emptyBrief(now: string): AgentBrief {
  return {
    version: 1,
    role: emptyField(now), audience: emptyField(now), tasks: emptyField(now), schedulingMode: emptyField(now),
    pricePolicy: emptyField(now), ask: emptyField(now), handoff: emptyField(now), agentHours: emptyField(now),
    knowledge: emptyField(now), startedAt: now,
  };
}

export const fieldOf = (brief: AgentBrief, code: QuestionCode): BriefField<unknown> | undefined => brief[FIELD_OF[code]] as BriefField<unknown> | undefined;

/** Respondida de verdade: o dono confirmou (ou a IA entendeu e o dono disse sim). */
export const isConfirmed = (field: BriefField<unknown> | undefined): boolean => field?.state === "confirmado" && field.value != null;
export const isSkipped = (field: BriefField<unknown> | undefined): boolean => field?.state === "pulado";
/** Fora da fila de perguntas: confirmada ou pulada. `a_confirmar` volta para a conversa pedir o "sim". */
export const isSettled = (field: BriefField<unknown> | undefined): boolean => isConfirmed(field) || isSkipped(field);

export const currentTasks = (brief: AgentBrief): string[] => brief.tasks.value ?? [];
export const currentRole = (brief: AgentBrief): AgentFunction | null => brief.role.value;
