/**
 * Ferramentas do modo `agent_flow`: gravar, pular e voltar uma pergunta do
 * roteiro, propor mensagem automática (cartão) e corrigir o teste rápido.
 * O modelo nunca grava config real: as respostas vão para a ficha do agente
 * (`agentBriefService`) e o resto passa por cartão. Conta e agente vêm do ator.
 */
import type { LlmToolCall, LlmToolSchema } from "@/modules/ai";
import type { Actor, AssistantService, ChangeView } from "../types";
import type { HistoryStore } from "../chat/history";
import { fenced } from "../chat/prompt";
import { AUTOMATIC_CAPABILITY, followUpParams, reminderParams, type AutomaticKind } from "./automatic";
import { saveCorrection } from "./corrections";
import type { FlowEffects } from "./effects";
import { isAffirmative } from "./words";
import type { FlowDeps, FlowProfile } from "./types";
import type { QuestionCode } from "@/modules/agent-brief/types";

export const FLOW_TOOL_NAMES = ["responder_pergunta", "pular", "voltar", "propor_automatica", "corrigir", "testar_outra"] as const;

export type FlowToolCtx = {
  flow: FlowDeps;
  history: HistoryStore;
  service: AssistantService;
  /** Fala atual do dono: só ela pode ser o "sim". */
  text: string;
  quickTestShown: boolean;
};

export type FlowOutcome = { result: Record<string, unknown>; proposal?: ChangeView; effects?: FlowEffects };

const CODES: QuestionCode[] = ["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9", "B10"];
const code = { type: "string", enum: CODES, description: "Código da pergunta do roteiro." };
const fail = (erro: string): FlowOutcome => ({ result: { ok: false, erro } });
const isCode = (value: unknown): value is QuestionCode => typeof value === "string" && (CODES as string[]).includes(value);

export function flowTools(): LlmToolSchema[] {
  return [
    {
      name: "responder_pergunta",
      description: "Grava a resposta de uma pergunta do roteiro na ficha do agente. Resposta direta do dono grava na hora. Se VOCÊ deduziu a resposta de um texto solto, envie deduzida=true: o servidor só grava depois do \"sim\" do dono (confirmado=true na chamada seguinte).",
      parameters: {
        type: "object",
        properties: {
          code,
          answer: { description: "Valor da resposta, no formato da pergunta (função, texto, lista de textos, política de preço...)." },
          deduzida: { type: "boolean" },
          confirmado: { type: "boolean", description: "O dono acabou de dizer sim ao que você repetiu." },
        },
        required: ["code", "answer"],
      },
    },
    { name: "pular", description: "O dono quer pular esta pergunta. Ela entra em \"falta configurar\".", parameters: { type: "object", properties: { code }, required: ["code"] } },
    { name: "voltar", description: "O dono quer mudar uma resposta. Reabre a pergunta; depois faça a pergunta de novo.", parameters: { type: "object", properties: { code }, required: ["code"] } },
    {
      name: "propor_automatica",
      description: "Cria o cartão de uma mensagem automática pedida pelas tarefas: lembrete (um dia antes) ou retomada (2º e 5º dia). Nada liga até o dono tocar em Ligar.",
      parameters: { type: "object", properties: { tipo: { type: "string", enum: ["lembrete", "retomada"] }, texto: { type: "string", description: "Texto da mensagem, só se o dono pediu um específico." } }, required: ["tipo"] },
    },
    {
      name: "corrigir",
      description: "Depois do teste rápido, o dono escreveu como responderia. Passe a regra que você entendeu em uma frase com deduzida=true; só depois do \"sim\" chame de novo com confirmado=true.",
      parameters: { type: "object", properties: { regra: { type: "string" }, deduzida: { type: "boolean" }, confirmado: { type: "boolean" } }, required: ["regra"] },
    },
    { name: "testar_outra", description: "O dono quer ver o agente responder a outra pergunta.", parameters: { type: "object", properties: {} } },
  ];
}

/** Resposta deduzida só vale com "sim" do dono nesta mesma fala. */
function needsYes(args: Record<string, unknown>, text: string): boolean {
  return args.deduzida === true && !(args.confirmado === true && isAffirmative(text));
}

const WAITING: FlowOutcome = {
  result: { ok: true, gravado: false, aguardando: "sim", instrucao: "Nada foi gravado. Repita em uma frase o que entendeu e peça o \"sim\". Quando ele disser sim, chame de novo com confirmado=true." },
};

/** Efeitos que dependem de qual pergunta foi respondida (ou pulada). */
async function effectsAfter(actor: Actor, answered: QuestionCode, ctx: FlowToolCtx): Promise<{ effects: FlowEffects; extra: Record<string, unknown> }> {
  const { flow } = ctx;
  const brief = await flow.brief.getBrief(actor.tenantId, actor.agentId);
  const profile = await flow.profile(actor.tenantId);
  const applicable = flow.brief.applicableQuestions(brief.role.value, profile.niche);
  const trigger = answered === "B5" || (answered === "B3" && !applicable.includes("B5"));
  const next = await flow.brief.nextQuestion(actor.tenantId, actor.agentId);
  const effects: FlowEffects = {};
  const extra: Record<string, unknown> = { proxima: next?.code ?? null };
  if (trigger) {
    effects.rebuild = true;
    if (!ctx.quickTestShown) {
      effects.quickTest = "auto";
      extra.teste_rapido = "O sistema vai mostrar o teste rápido agora. Reaja em uma frase e NÃO faça a próxima pergunta.";
    }
  }
  if (!next) {
    effects.done = true;
    effects.rebuild = true;
    extra.fim = "Todas as perguntas foram respondidas. O sistema mostra o fechamento; diga em uma frase que acabou.";
  }
  Object.assign(extra, await priceWarning(answered, brief.pricePolicy.value, profile));
  return { effects, extra };
}

/** B5: regra que cita valor, mas o Perfil não tem valor de serviço. Pede e grava no Perfil, nunca no agente. */
async function priceWarning(answered: QuestionCode, policy: string | null, profile: FlowProfile): Promise<Record<string, unknown>> {
  const needsValue = answered === "B5" && (policy === "valor" || policy === "a_partir_de") && profile.pricedServices === 0;
  return needsValue
    ? { falta_no_perfil: "O Perfil não tem valor dos serviços. Pergunte o valor e proponha a mudança no Perfil com `propor` (business_info, services com priceCents em centavos)." }
    : {};
}

async function saveAndReport(actor: Actor, c: QuestionCode, answer: unknown, ctx: FlowToolCtx, opts: { origin: "dono" | "ia"; state: "confirmado" | "pulado" | "vazio" }): Promise<FlowOutcome> {
  const saved = await ctx.flow.brief.saveAnswer(actor.tenantId, actor.agentId, c, answer, opts);
  if (!saved.ok) return fail(fenced(saved.error, 300));
  if (opts.state === "vazio") return { result: { ok: true, reaberta: c, instrucao: "Resposta apagada. Faça a pergunta de novo." } };
  const { effects, extra } = await effectsAfter(actor, c, ctx);
  return { result: { ok: true, gravado: opts.state === "confirmado", pulada: opts.state === "pulado", codigo: c, desfazer: "O dono pode pedir para desfazer ou voltar.", ...extra }, effects };
}

async function answerQuestion(actor: Actor, args: Record<string, unknown>, ctx: FlowToolCtx): Promise<FlowOutcome> {
  if (!isCode(args.code)) return fail("Código de pergunta inválido.");
  if (args.answer === undefined || args.answer === null) return fail("Informe a resposta.");
  if (needsYes(args, ctx.text)) return WAITING;
  const brief = await ctx.flow.brief.getBrief(actor.tenantId, actor.agentId);
  const niche = (await ctx.flow.profile(actor.tenantId)).niche;
  if (args.code !== "B1" && !ctx.flow.brief.applicableQuestions(brief.role.value, niche).includes(args.code)) {
    return fail("Esta pergunta não se aplica à função deste agente.");
  }
  return saveAndReport(actor, args.code, args.answer, ctx, { origin: args.deduzida === true ? "ia" : "dono", state: "confirmado" });
}

/** Cartão de mensagem automática: o mesmo `propor` das outras funções, com os padrões do roteiro. */
async function proposeAutomatic(actor: Actor, args: Record<string, unknown>, ctx: FlowToolCtx): Promise<FlowOutcome> {
  const kind = args.tipo as AutomaticKind;
  if (kind !== "lembrete" && kind !== "retomada") return fail("Tipo inválido.");
  const key = AUTOMATIC_CAPABILITY[kind];
  const profile = await ctx.flow.profile(actor.tenantId);
  const hours = profile.values.businessHours;
  const texto = typeof args.texto === "string" ? args.texto.slice(0, 500) : undefined;
  const params = kind === "lembrete" ? reminderParams(profile.niche, hours, texto) : followUpParams(hours, texto);
  const proposed = await ctx.service.proposeChange(actor, key, params);
  if (!proposed.ok) return fail(fenced(proposed.error, 400));
  const change = proposed.value;
  return {
    result: { ok: true, resumo: change.summary, precisaConfirmacao: change.needsConfirmation, mensagem: "Cartão criado. Nada está ligado: o dono decide no cartão (Ligar, Mudar texto ou horário, Agora não)." },
    proposal: change,
  };
}

async function correct(actor: Actor, args: Record<string, unknown>, ctx: FlowToolCtx): Promise<FlowOutcome> {
  const rule = typeof args.regra === "string" ? args.regra.trim() : "";
  if (!rule) return fail("Informe a regra que você entendeu.");
  if (needsYes({ deduzida: true, confirmado: args.confirmado }, ctx.text)) return WAITING;
  const entry = await saveCorrection(ctx.history, actor, rule);
  return { result: { ok: true, gravado: true, mensagem: "Regra anotada. O sistema mostra o teste de novo; reaja em uma frase." }, effects: { rebuild: true, quickTest: "mesma", messages: [entry] } };
}

export async function runFlowTool(actor: Actor, call: LlmToolCall, ctx: FlowToolCtx): Promise<FlowOutcome> {
  const args = call.arguments ?? {};
  try {
    switch (call.name) {
      case "responder_pergunta": return await answerQuestion(actor, args, ctx);
      case "pular":
        return isCode(args.code) ? await saveAndReport(actor, args.code, null, ctx, { origin: "dono", state: "pulado" }) : fail("Código de pergunta inválido.");
      case "voltar":
        return isCode(args.code) ? await saveAndReport(actor, args.code, null, ctx, { origin: "dono", state: "vazio" }) : fail("Código de pergunta inválido.");
      case "propor_automatica": return await proposeAutomatic(actor, args, ctx);
      case "corrigir": return await correct(actor, args, ctx);
      case "testar_outra": return { result: { ok: true, mensagem: "O sistema mostra outra situação agora." }, effects: { quickTest: "outra" } };
      default: return fail("Função desconhecida.");
    }
  } catch {
    return fail("Não consegui executar agora.");
  }
}
