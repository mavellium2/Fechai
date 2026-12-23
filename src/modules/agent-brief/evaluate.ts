import type { BriefContext } from "./context";
import { QUESTION_LABELS, taskNeed, type TaskNeed } from "./constants";
import { currentRole, currentTasks, effectiveQuestions, fieldOf, isConfirmed } from "./rules";
import type { Closing, QuestionCode } from "./types";

/** Decisões puras sobre a configuração real: o que impede ativar e o que o agente faz. */

export type Gap = { code: QuestionCode | "ativacao"; message: string };

const has = (value: unknown): boolean => value != null && value !== "" && !(Array.isArray(value) && value.length === 0);
const profileReady = (ctx: BriefContext, key: string): boolean => has(ctx.profileValues[key]) && !ctx.profileUnconfirmed.includes(key);

const MISSING_TEXT: Record<QuestionCode, string> = {
  B1: "Falta dizer o que o agente vai fazer.",
  B2: "Falta dizer quem o agente atende.",
  B3: "Falta escolher ao menos uma tarefa para o agente.",
  B4: "Falta dizer se ele marca direto ou só anota para a equipe confirmar.",
  B5: "Falta dizer o que o agente pode falar de preço.",
  B6: "Falta dizer o que o agente precisa perguntar para a pessoa.",
  B7: "Falta dizer quando o agente chama alguém da equipe, e quem.",
  B8: "Falta dizer em que horário o agente responde.",
  B9: "Falta dizer o que só ele precisa saber ou o que nunca deve dizer.",
  B10: "Falta dar um nome ao agente.",
};

/** Perguntas que a ativação exige (B7 e o nome têm checagem própria). B6, B8 e B9 pulados entram só no "falta configurar". */
const REQUIRED_FOR_ACTIVATION: QuestionCode[] = ["B1", "B2", "B3", "B5"];

function handoffGap(ctx: BriefContext): Gap | null {
  const handoff = ctx.brief.handoff;
  const ready = isConfirmed(handoff) && (handoff.value?.triggers.length ?? 0) > 0;
  if (!ready) return { code: "B7", message: MISSING_TEXT.B7 };
  if (!handoff.value?.who?.trim()) {
    const imob = ctx.niche === "imobiliaria";
    return { code: "B7", message: imob ? "Falta dizer quem recebe os contatos (o corretor ou a equipe)." : "Falta dizer quem o agente chama quando precisa de uma pessoa." };
  }
  return null;
}

function nameGap(ctx: BriefContext): Gap | null {
  const named = ctx.personaName || (isConfirmed(ctx.brief.agentName) ? ctx.brief.agentName?.value : null);
  return named ? null : { code: "B10", message: MISSING_TEXT.B10 };
}

function profileGaps(ctx: BriefContext): Gap[] {
  if (ctx.niche === "odontologia") {
    const gaps: Gap[] = [];
    if (!profileReady(ctx, "urgency")) gaps.push({ code: "ativacao", message: "Falta dizer o que o agente faz quando o paciente chega com urgência." });
    if (ctx.brief.role.value === "atender_agendar" && !profileReady(ctx, "evaluation")) {
      gaps.push({ code: "ativacao", message: "Falta a informação sobre a avaliação (se existe, quanto custa e o que inclui) no cadastro da clínica." });
    }
    return gaps;
  }
  return [];
}

/** Tudo que falta para ativar, com o motivo em português claro. WhatsApp conectado é conferido por quem ativa. */
export function activationGaps(ctx: BriefContext): Gap[] {
  const { brief } = ctx;
  const questions = effectiveQuestions(currentRole(brief), currentTasks(brief), ctx.niche);
  const gaps: Gap[] = [];
  for (const code of REQUIRED_FOR_ACTIVATION) {
    if (questions.includes(code) && !isConfirmed(fieldOf(brief, code))) gaps.push({ code, message: MISSING_TEXT[code] });
  }
  const handoff = handoffGap(ctx);
  if (handoff) gaps.push(handoff);
  const named = nameGap(ctx);
  if (named) gaps.push(named);
  gaps.push(...profileGaps(ctx));
  return gaps;
}

/** A tarefa está ligada e configurada de verdade? */
function taskReady(need: TaskNeed | null, ctx: BriefContext): boolean {
  if (!need || need.kind === "none") return true;
  if (need.kind === "action") return ctx.actions.has(need.key);
  if (need.kind === "reminder") return ctx.reminderConfigured || ctx.actions.has("follow_up");
  const mode = ctx.brief.schedulingMode;
  if (mode.value === "direto") return ctx.hasAgenda && ctx.actions.has("schedule_meeting");
  return mode.value === "anotar" && (ctx.actions.has("register_lead") || ctx.actions.has("handoff_human"));
}

function doesLine(task: string, need: TaskNeed | null, ctx: BriefContext): string {
  if (need?.kind === "schedule" && ctx.brief.schedulingMode.value === "anotar") return `${task}: anota o melhor dia e período e avisa a equipe para confirmar`;
  if (need?.kind === "schedule") return `${task}: direto na agenda`;
  return task;
}

function doesNotLines(ctx: BriefContext): string[] {
  const { brief, niche } = ctx;
  const lines: string[] = [];
  const marks = brief.schedulingMode.value === "direto" && ctx.hasAgenda && ctx.actions.has("schedule_meeting");
  if (!marks) lines.push("Não marca direto na agenda");
  if (brief.pricePolicy.state === "confirmado" && brief.pricePolicy.value === "nao_fala") lines.push("Não passa preço");
  if (niche === "odontologia") lines.push("Não dá diagnóstico, não indica remédio e não garante resultado");
  else if (niche === "imobiliaria") lines.push("Não inventa imóvel nem confirma disponibilidade sem fonte atual");
  else lines.push("Não dá orientação profissional de saúde, direito ou finanças");
  return lines;
}

/** Fechamento: "Ele já faz / Ele não faz / Falta configurar", pela configuração real. */
export function buildClosing(ctx: BriefContext): Closing {
  const { brief, niche } = ctx;
  const does: string[] = [];
  const missing: Closing["missing"] = [];
  for (const task of currentTasks(brief)) {
    const need = taskNeed(task, niche);
    if (taskReady(need, ctx)) does.push(doesLine(task, need, ctx));
    else missing.push({ code: "B3", label: `"${task}" ainda não está ligada ou configurada.` });
  }
  const handoff = brief.handoff.value;
  if (isConfirmed(brief.handoff) && handoff?.who && (ctx.actions.has("handoff_human") || handoff.triggers.length > 0)) {
    does.push(`Chama ${handoff.who} quando: ${handoff.triggers.join(", ").toLowerCase()}`);
  }
  const role = currentRole(brief);
  const questions = effectiveQuestions(role, currentTasks(brief), niche);
  for (const code of questions) {
    const field = fieldOf(brief, code);
    const notAsked = (code === "B4" && !ctx.hasAgenda) || (code === "B10" && !nameGap(ctx));
    if (!isConfirmed(field) && !notAsked) missing.push({ code, label: `${QUESTION_LABELS[code]} (${field?.state === "pulado" ? "você pulou" : "ainda não respondido"}).` });
  }
  for (const gap of activationGaps(ctx)) {
    if (gap.code === "ativacao" || !missing.some((item) => item.code === gap.code)) missing.push({ code: gap.code, label: gap.message });
  }
  return { does, doesNot: doesNotLines(ctx), missing: dedupeMissing(missing) };
}

function dedupeMissing(items: Closing["missing"]): Closing["missing"] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.code}:${item.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
