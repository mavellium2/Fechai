import { prisma } from "@/lib/prisma";
import type { Niche } from "@/modules/agent-profile/fields";
import { parseAnswer } from "./answers";
import { loadContext, normalizeBrief, type BriefContext } from "./context";
import {
  B3_CLOSING_SHORTCUT, MISSING_PRICES_TEXT, NO_CALENDAR_LIMIT, SHORTCUTS, defaultTasks, questionText, suggestedAsk, suggestedTriggers,
} from "./constants";
import { activationGaps, buildClosing } from "./evaluate";
import { FIELD_OF, applicableQuestions, currentRole, currentTasks, effectiveQuestions, fieldOf, isSettled } from "./rules";
import type { AgentBrief, AgentBriefService, AgentFunction, BriefField, FieldOrigin, FieldState, Question, QuestionCode } from "./types";

/**
 * Roteiro do Fluxo B (docs/SDD/roteiro-de-entrada.md). A ficha mora em `Agent.brief`.
 * Toda leitura e gravação confere tenantId + agentId. Telemetria: só código e hora.
 */

const nowIso = () => new Date().toISOString();

const stamp = <T>(value: T | null, state: FieldState, origin: FieldOrigin, updatedAt: string): BriefField<T> => ({ value, state, origin, updatedAt });

/** Grava a ficha inteira do agente da conta. `false` se o agente não é desta conta. */
async function persist(tenantId: string, agentId: string, brief: AgentBrief): Promise<boolean> {
  const result = await prisma.agent.updateMany({ where: { id: agentId, tenantId }, data: { brief: brief as unknown as object } });
  return result.count === 1;
}

/** Medição do roteiro: só o código da pergunta e a hora. Falhar aqui nunca atrapalha a conversa. */
async function recordEvent(tenantId: string, agentId: string, code: QuestionCode): Promise<void> {
  await prisma.agentFlowEvent.create({ data: { tenantId, agentId, code } }).catch(() => undefined);
}

export async function getBrief(tenantId: string, agentId: string): Promise<AgentBrief> {
  const agent = await prisma.agent.findFirst({ where: { id: agentId, tenantId }, select: { brief: true } });
  if (!agent) throw new Error("Agente não encontrado nesta conta.");
  const brief = normalizeBrief(agent.brief, nowIso());
  if (!agent.brief) await persist(tenantId, agentId, brief);
  return brief;
}

/** Aplica os campos validados à ficha, carimbando estado, origem e data. */
function applyFields(brief: AgentBrief, code: QuestionCode, fields: Record<string, unknown>, state: FieldState, origin: FieldOrigin, at: string): AgentBrief {
  const next: Record<string, unknown> = { ...brief };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) next[key] = stamp(value, state, origin, at);
  }
  next.lastCode = code;
  return next as AgentBrief;
}

function skipField(brief: AgentBrief, code: QuestionCode, at: string): AgentBrief {
  const next: Record<string, unknown> = { ...brief, [FIELD_OF[code]]: stamp(null, "pulado", "dono", at), lastCode: code };
  return next as AgentBrief;
}

function allSettled(brief: AgentBrief, niche: Niche): boolean {
  return effectiveQuestions(currentRole(brief), currentTasks(brief), niche).every((code) => isSettled(fieldOf(brief, code)));
}

type SaveResult = { ok: true; brief: AgentBrief } | { ok: false; error: string };

export async function saveAnswer(
  tenantId: string,
  agentId: string,
  code: QuestionCode,
  answer: unknown,
  opts: { origin: FieldOrigin; state?: FieldState },
): Promise<SaveResult> {
  const at = nowIso();
  const ctx = await loadContext(tenantId, agentId, at);
  if (!ctx) return { ok: false, error: "Agente não encontrado nesta conta." };
  if (opts.state === "vazio") return { ok: false, error: "Para apagar uma resposta, grave a pergunta de novo ou pule." };

  const skipping = answer === "pulado" || opts.state === "pulado";
  let brief: AgentBrief;
  if (skipping) {
    brief = skipField(ctx.brief, code, at);
  } else {
    const checked = checkAnswer(ctx, code, answer);
    if (!checked.ok) return checked;
    const state = opts.state ?? (opts.origin === "dono" ? "confirmado" : "a_confirmar");
    brief = applyFields(ctx.brief, code, checked.fields, state, opts.origin, at);
  }
  if (allSettled(brief, ctx.niche) && !brief.completedAt) brief = { ...brief, completedAt: at };
  if (!(await persist(tenantId, agentId, brief))) return { ok: false, error: "Agente não encontrado nesta conta." };
  await recordEvent(tenantId, agentId, code);
  return { ok: true, brief };
}

function checkAnswer(ctx: BriefContext, code: QuestionCode, answer: unknown): { ok: true; fields: Record<string, unknown> } | { ok: false; error: string } {
  if (code === "B4" && answer === "direto" && !ctx.hasAgenda) return { ok: false, error: NO_CALENDAR_LIMIT };
  return parseAnswer(code, answer, ctx.niche);
}

function applicable(role: AgentFunction | null, niche: Niche): QuestionCode[] {
  return applicableQuestions(role, niche);
}

function buildQuestion(code: QuestionCode, ctx: BriefContext): Question {
  const role = currentRole(ctx.brief);
  const base = questionText(code, ctx.niche);
  let shortcuts = [...SHORTCUTS[code]];
  let text = base;
  if (code === "B3" && role) shortcuts = [...defaultTasks(role, ctx.niche), B3_CLOSING_SHORTCUT];
  if (code === "B6") shortcuts = suggestedAsk(ctx.niche, role);
  if (code === "B7") shortcuts = suggestedTriggers(ctx.niche).suggested;
  if (code === "B5" && !hasPrices(ctx)) text = `${base} ${MISSING_PRICES_TEXT}`;
  return { code, text, shortcuts, skippable: true };
}

const hasPrices = (ctx: BriefContext): boolean => {
  const services = ctx.profileValues.services;
  return Array.isArray(services) && services.some((item) => typeof (item as { priceCents?: unknown })?.priceCents === "number");
};

/** Sem agenda conectada a B4 não existe: guarda "anotar" como padrão a confirmar e segue. */
async function settleWithoutAgenda(tenantId: string, agentId: string, ctx: BriefContext): Promise<void> {
  if (ctx.brief.schedulingMode.state !== "vazio") return;
  const at = nowIso();
  const brief = { ...ctx.brief, schedulingMode: stamp<"anotar">("anotar", "a_confirmar", "ia", at) } as AgentBrief;
  await persist(tenantId, agentId, brief);
}

export async function nextQuestion(tenantId: string, agentId: string): Promise<Question | null> {
  const ctx = await loadContext(tenantId, agentId, nowIso());
  if (!ctx) return null;
  const questions = effectiveQuestions(currentRole(ctx.brief), currentTasks(ctx.brief), ctx.niche);
  for (const code of questions) {
    if (code === "B4" && !ctx.hasAgenda) {
      await settleWithoutAgenda(tenantId, agentId, ctx);
      continue;
    }
    const settled = isSettled(fieldOf(ctx.brief, code)) || (code === "B10" && ctx.personaName != null);
    if (!settled) return buildQuestion(code, ctx);
  }
  return null;
}

export async function activationBlockers(tenantId: string, agentId: string): Promise<string[]> {
  const ctx = await loadContext(tenantId, agentId, nowIso());
  if (!ctx) return ["Agente não encontrado nesta conta."];
  return activationGaps(ctx).map((gap) => gap.message);
}

export async function closing(tenantId: string, agentId: string) {
  const ctx = await loadContext(tenantId, agentId, nowIso());
  if (!ctx) return { does: [], doesNot: [], missing: [] };
  return buildClosing(ctx);
}

export { copyBriefFrom } from "./copy";

export const agentBriefService: AgentBriefService = {
  getBrief,
  saveAnswer,
  applicableQuestions: applicable,
  nextQuestion,
  activationBlockers,
  closing,
};
