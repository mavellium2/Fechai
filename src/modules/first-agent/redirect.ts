// Quando o painel leva a conta ao primeiro agente. Função pura: sem banco, o layout só a chama.
import type { OnboardingStatus } from "@prisma/client";

export const FIRST_AGENT_PATH = "/primeiro-agente";
/** Cookie de sessão (sem validade): o redirecionamento acontece uma vez por navegação. */
export const FIRST_AGENT_SEEN_COOKIE = "fechai_pa_visto";
/** Rota que grava o cookie e volta para a página; o layout nunca grava cookie. */
export const FIRST_AGENT_ENTER_PATH = "/api/primeiro-agente/entrar";

/** Etapas em que o primeiro agente ainda não foi ativado. */
export const FIRST_AGENT_STATUSES: OnboardingStatus[] = ["testando", "conectando", "conectado"];

export type FirstAgentGate = {
  onboardingCompleted: boolean;
  /** Estado da sessão de onboarding; nulo se a conta não tem sessão. */
  session: { status: OnboardingStatus; completedAt: Date | null } | null;
  canManageAccount: boolean;
  affiliateOnly: boolean;
  /** O cookie de sessão já existe. */
  seen: boolean;
};

/** O primeiro agente está em andamento: nem ativado nem adiado ("Conectar depois"). */
export function firstAgentPending(session: FirstAgentGate["session"]): boolean {
  return Boolean(session && FIRST_AGENT_STATUSES.includes(session.status) && !session.completedAt);
}

/**
 * O layout do painel manda para /primeiro-agente quando a descoberta terminou,
 * o primeiro agente está pendente e a pessoa ainda não foi levada nesta sessão
 * de navegação. Sem loop: a rota `entrar` grava o cookie antes de voltar.
 */
export function shouldRedirectToFirstAgent(gate: FirstAgentGate): boolean {
  return gate.onboardingCompleted && gate.canManageAccount && !gate.affiliateOnly && !gate.seen && firstAgentPending(gate.session);
}
