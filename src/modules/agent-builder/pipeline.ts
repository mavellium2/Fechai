import type { AgentBrief, AgentFunction } from "@/modules/agent-brief/types";
import { agentBriefService } from "@/modules/agent-brief/service";
import { nicheOfTenant } from "@/modules/agent-profile/service";
import type { Niche } from "@/modules/agent-profile/fields";
import { getBusinessFacts } from "@/modules/business-profile/service";
import type { BusinessFacts } from "@/modules/business-profile/types";
import { logProtectedFailure } from "@/lib/protected-log";
import { assemblePrompt } from "./assemble";
import { defaultLayers, emptyBrief, type DefaultContext } from "./defaults";
import { factLeaks } from "./facts-text";
import { BUILDER_INSTRUCTIONS, REVIEWER_INSTRUCTIONS } from "./instructions";
import { builderMessage, reviewerMessage, type AgentIdentity } from "./inputs";
import { buildLimitsLayer, FORMAT_LAYER } from "./layers";
import { callJson } from "./llm";
import { nicheKnowledge } from "./niches";
import { cleanOwnerText } from "./sanitize";
import { findAgent, isRecord, saveVersion } from "./store";
import { builderOutputSchema, reviewerOutputSchema, type BuilderOutput, type PromptLayers, type PromptSource, type ReviewProblem } from "./types";

/** Quantas vezes a construtora corrige depois de uma reprovação. */
export const MAX_CORRECTIONS = 2;

export type FallbackReason = "ia_indisponivel" | "construtora_invalida" | "revisora_indisponivel" | "revisora_reprovou" | "vazamento_de_fatos";

export type BuildOptions = {
  /** Correções que o dono aprovou no teste ("sim" dele), em texto. */
  corrections?: string[];
};

export type BuildResult =
  | {
      ok: true;
      source: PromptSource;
      version: number;
      prompt: string;
      resumo: string;
      /** Dados que faltam: voltam para a entrevistadora, que pergunta ao dono. */
      faltando: string[];
      fallbackReason?: FallbackReason;
      /** A base do nicho ainda precisa de revisão profissional antes de ir ao ar. */
      nicheNeedsReview: boolean;
    }
  | { ok: false; error: "not_found" | "save_failed"; source: PromptSource | null };

type Loaded = {
  tenantId: string;
  brief: AgentBrief;
  niche: Niche;
  facts: BusinessFacts;
  identity: AgentIdentity;
  agentName: string;
  systemPrompt: string;
};

const EMPTY_FACTS: BusinessFacts = { address: null, services: [], payment: [], insurances: [], businessHours: {} };

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function load(tenantId: string, agentId: string): Promise<Loaded | null> {
  const agent = await findAgent(tenantId, agentId);
  if (!agent) return null;
  // A ficha e os fatos nunca derrubam a montagem: sem eles, o padrão seguro vale.
  const [brief, niche, facts] = await Promise.all([
    agentBriefService.getBrief(tenantId, agentId).catch(() => emptyBrief()),
    nicheOfTenant(tenantId).catch((): Niche => "outro"),
    getBusinessFacts(tenantId).catch(() => EMPTY_FACTS),
  ]);
  const draft = isRecord(agent.personaDraft) ? agent.personaDraft : {};
  const identity: AgentIdentity = {
    name: agent.name,
    businessName: str(draft.businessName),
    ramo: str(draft.sector),
    toneText: str(draft.tone),
  };
  return { tenantId, brief, niche, facts, identity, agentName: agent.name, systemPrompt: agent.systemPrompt };
}

function defaultContext(loaded: Loaded): DefaultContext {
  return { agentName: loaded.agentName, businessName: loaded.identity.businessName, ramo: loaded.identity.ramo, tone: loaded.brief.tone?.value ?? null };
}

/** Texto da IA em camada: sem `<`/`>` (nada fecha uma tag do prompt), linhas preservadas. */
const clean = (text: string) => cleanOwnerText(text, { keepLines: true });

function layersFromBuilder(output: BuilderOutput, limites: string): PromptLayers {
  return {
    quemE: clean(output.quem_e),
    missao: clean(output.missao),
    conhecimento: clean(output.conhecimento_do_ramo),
    conduzir: output.como_conduzir.map(clean).filter(Boolean),
    exemplos: output.exemplos.map((item) => ({ pessoa: clean(item.pessoa), agente: clean(item.agente) })),
    limites,
    formato: FORMAT_LAYER,
    resumo: clean(output.resumo_para_o_dono),
  };
}

type Attempt =
  | { kind: "approved"; layers: PromptLayers; builder: BuilderOutput; problems: ReviewProblem[] }
  | { kind: "failed"; reason: FallbackReason; problems: ReviewProblem[]; builder: BuilderOutput | null; stop: boolean };

/** Uma rodada: construtora, conferência de fatos e revisora. */
async function runRound(loaded: Loaded, limites: string, problems: ReviewProblem[], opts: BuildOptions, alerts: string[]): Promise<Attempt> {
  const message = builderMessage({ ...loaded, limits: limites, corrections: opts.corrections ?? [], problems });
  alerts.push(...message.alerts);
  const built = await callJson(BUILDER_INSTRUCTIONS.text, message.text, builderOutputSchema, loaded.tenantId);
  if (!built.ok) {
    if (built.reason === "unavailable") return { kind: "failed", reason: "ia_indisponivel", problems, builder: null, stop: true };
    const invalid = [{ camada: "entrega", motivo: "A resposta não seguiu o JSON pedido.", correcao: "Responda somente com o JSON do formato combinado." }];
    return { kind: "failed", reason: "construtora_invalida", problems: invalid, builder: null, stop: false };
  }
  alerts.push(...built.data.alertas);
  const leaks = factLeaks(built.data, loaded.facts);
  if (leaks.length) return { kind: "failed", reason: "vazamento_de_fatos", problems: leaks, builder: built.data, stop: false };

  const layers = layersFromBuilder(built.data, limites);
  const review = await callJson(REVIEWER_INSTRUCTIONS.text, reviewerMessage(assemblePrompt(layers), loaded.facts), reviewerOutputSchema, loaded.tenantId);
  if (!review.ok) return { kind: "failed", reason: "revisora_indisponivel", problems, builder: built.data, stop: true };
  if (review.data.aprovado) return { kind: "approved", layers, builder: built.data, problems: [] };
  return { kind: "failed", reason: "revisora_reprovou", problems: review.data.problemas, builder: built.data, stop: false };
}

type Outcome = { source: PromptSource; layers: PromptLayers; builder: BuilderOutput | null; attempts: number; problems: ReviewProblem[]; fallbackReason?: FallbackReason };

async function construct(loaded: Loaded, limites: string, opts: BuildOptions, alerts: string[]): Promise<Outcome> {
  let problems: ReviewProblem[] = [];
  let builder: BuilderOutput | null = null;
  let reason: FallbackReason = "construtora_invalida";
  for (let attempt = 1; attempt <= MAX_CORRECTIONS + 1; attempt++) {
    const round = await runRound(loaded, limites, problems, opts, alerts);
    if (round.kind === "approved") return { source: "construtora", layers: round.layers, builder: round.builder, attempts: attempt, problems: [] };
    problems = round.problems;
    builder = round.builder ?? builder;
    reason = round.reason;
    if (round.stop) return fallbackOutcome(loaded, limites, builder, attempt, problems, reason);
  }
  return fallbackOutcome(loaded, limites, builder, MAX_CORRECTIONS + 1, problems, reason);
}

function fallbackOutcome(loaded: Loaded, limites: string, builder: BuilderOutput | null, attempts: number, problems: ReviewProblem[], reason: FallbackReason): Outcome {
  const role: AgentFunction | null = loaded.brief.role.value;
  const layers: PromptLayers = { ...defaultLayers(role, loaded.niche, defaultContext(loaded)), limites, formato: FORMAT_LAYER };
  return { source: "padrao", layers, builder, attempts, problems, fallbackReason: reason };
}

/**
 * Monta o prompt do agente: construtora, sistema (limites e formato), revisora,
 * até duas correções e, se ainda falhar, o prompt padrão da função e do nicho.
 * Grava a versão e o `Agent.systemPrompt`. Nunca lança; o dono nunca fica travado.
 */
export async function buildAgentPrompt(tenantId: string, agentId: string, opts: BuildOptions = {}): Promise<BuildResult> {
  let source: PromptSource | null = null;
  try {
    const loaded = await load(tenantId, agentId);
    if (!loaded) return { ok: false, error: "not_found", source };
    const limits = buildLimitsLayer(loaded.brief, loaded.niche);
    const alerts = [...limits.alerts];
    const outcome = await construct(loaded, limits.text, opts, alerts);
    source = outcome.source;
    const prompt = assemblePrompt(outcome.layers);
    const knowledge = nicheKnowledge(loaded.niche);
    const faltando = outcome.builder?.faltando ?? [];
    const review = {
      approved: outcome.source === "construtora",
      attempts: outcome.attempts,
      problems: outcome.problems,
      faltando,
      alerts,
      fallbackReason: outcome.fallbackReason ?? null,
      builderVersion: BUILDER_INSTRUCTIONS.version,
      reviewerVersion: REVIEWER_INSTRUCTIONS.version,
      nicheKnowledgeVersion: knowledge?.version ?? null,
      nicheNeedsReview: knowledge?.needsReview ?? false,
      needsRebuild: false,
    };
    if (alerts.length) logProtectedFailure("[agent-builder] alertas da montagem registrados");
    if (outcome.fallbackReason) logProtectedFailure(`[agent-builder] prompt padrão usado: ${outcome.fallbackReason}`);
    const version = await saveVersion(tenantId, agentId, {
      layers: outcome.layers, prompt, review, source: outcome.source, previousSystemPrompt: loaded.systemPrompt || undefined,
    });
    return {
      ok: true, source: outcome.source, version, prompt, resumo: outcome.layers.resumo, faltando,
      fallbackReason: outcome.fallbackReason, nicheNeedsReview: knowledge?.needsReview ?? false,
    };
  } catch {
    logProtectedFailure("[agent-builder] montagem do prompt falhou");
    return { ok: false, error: "save_failed", source };
  }
}
