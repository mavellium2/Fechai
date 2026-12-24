/**
 * Teste rápido (roteiro de entrada, "Teste rápido"): depois da B5, ou da B3 nas
 * funções sem B5, o dono vê o agente respondendo a uma situação simulada.
 * Nenhuma mensagem chega a contato real: só `runSandbox`, que roda em conversa de teste.
 */
import type { Actor } from "../types";
import { shortcutLines } from "./words";
import type { AgentBrief, AgentFunction, FlowDeps, FlowProfile } from "./types";

export const QUICK_TEST_INTRO = "Já dá pra ver ele funcionando. Olha como ele responderia:";
export const QUICK_TEST_SHORTCUTS = ["Ficou bom", "Corrigir", "Testar outra pergunta"];

const first = (value: unknown): string => {
  const item = Array.isArray(value) ? value[0] : value;
  return typeof item === "string" ? item.trim() : "";
};

/** Situações simuladas da função, na ordem em que "Testar outra pergunta" as percorre. */
export function situationsFor(role: AgentFunction, profile: FlowProfile): string[] {
  const service = profile.serviceNames[0] ?? "";
  switch (role) {
    case "atender_agendar":
      if (profile.niche === "odontologia") {
        const treatment = first(profile.values.treatments) || service || "tratamento";
        return [`Quanto custa um ${treatment}?`, "Vocês atendem convênio?", "Qual o endereço de vocês?"];
      }
      if (profile.niche === "imobiliaria") {
        const type = first(profile.values.propertyTypes) || "apartamento";
        const region = first(profile.values.regions) || "região central";
        return [`Vocês têm ${type.toLowerCase()} em ${region}?`, "Dá para visitar no sábado?", "Qual o valor do condomínio?"];
      }
      return [service ? `Quanto custa ${service}?` : "Quanto custa?", "Qual o horário de vocês?", "Onde vocês ficam?"];
    case "confirmar_horarios": return ["Não vou conseguir ir amanhã", "Posso mudar para outro dia?", "Que horas é mesmo?"];
    case "retomar": return ["Achei caro", "Vou pensar e te falo", "Ainda tem esse horário?"];
    case "qualificar": return ["Vi o anúncio de vocês", "Quero saber mais", "Pode me ligar?"];
    case "curriculos": return ["Vocês estão contratando?", "Posso mandar meu currículo aqui?", "Quais vagas estão abertas?"];
    default: return [];
  }
}

const AI_ROLES: AgentFunction[] = ["campanha", "outra"];

/** Descrição da função, para a IA criar a frase (B1 "outra coisa" e campanha). */
function describe(brief: AgentBrief): string {
  const text = brief.roleText?.value ?? "";
  const tasks = brief.tasks.value?.join("; ") ?? "";
  return `${text} ${tasks}`.trim();
}

export type QuickTestResult = { ok: true; situacao: string; resposta: string } | { ok: false; error: string };
export type QuickTestOptions = { variant?: number; situation?: string };

const FAIL = { ok: false, error: "Não consegui rodar o teste agora." } as const;

async function pickSituation(tenantId: string, role: AgentFunction, brief: AgentBrief, profile: FlowProfile, deps: FlowDeps, opts: QuickTestOptions): Promise<string | null> {
  if (opts.situation) return opts.situation.slice(0, 300);
  if (AI_ROLES.includes(role)) return (await deps.generateSituation(tenantId, describe(brief))) ?? "Oi, queria saber mais.";
  const list = situationsFor(role, profile);
  return list.length ? list[(opts.variant ?? 0) % list.length]! : null;
}

/** Roda a situação no motor em teste e devolve o que o agente responderia. Conta e agente vêm do ator. */
export async function quickTest(actor: Actor, deps: FlowDeps, opts: QuickTestOptions = {}): Promise<QuickTestResult> {
  const brief = await deps.brief.getBrief(actor.tenantId, actor.agentId);
  const role = brief.role.value;
  if (!role) return FAIL;
  const profile = await deps.profile(actor.tenantId);
  const situacao = await pickSituation(actor.tenantId, role, brief, profile, deps, opts);
  if (!situacao) return FAIL;
  const run = await deps.runSandbox(actor.tenantId, actor.agentId, situacao);
  return run.ok ? { ok: true, situacao, resposta: run.reply } : FAIL;
}

export function quickTestMessage(result: { situacao: string; resposta: string }): string {
  return `${QUICK_TEST_INTRO}\n\nCliente: "${result.situacao}"\nAgente: ${result.resposta}\n\n${shortcutLines(QUICK_TEST_SHORTCUTS)}`;
}

/** Quantos testes já foram mostrados e qual foi a última situação (lida do histórico, sem estado novo). */
export function quickTestHistory(messages: readonly { role: string; content: string }[]): { shown: number; lastSituation: string | null } {
  const tests = messages.filter((m) => m.role === "assistant" && m.content.startsWith(QUICK_TEST_INTRO));
  const last = tests.at(-1)?.content.match(/Cliente: "([^"]*)"/);
  return { shown: tests.length, lastSituation: last?.[1] ?? null };
}
