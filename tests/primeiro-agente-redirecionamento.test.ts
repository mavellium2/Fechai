import { describe, expect, it } from "vitest";
import { firstAgentPending, shouldRedirectToFirstAgent, type FirstAgentGate } from "@/modules/first-agent/redirect";

const gate = (over: Partial<FirstAgentGate> = {}): FirstAgentGate => ({
  onboardingCompleted: true,
  session: { status: "testando", completedAt: null },
  canManageAccount: true,
  affiliateOnly: false,
  seen: false,
  ...over,
});

describe("shouldRedirectToFirstAgent", () => {
  it.each(["testando", "conectando", "conectado"] as const)("leva ao primeiro agente com a sessão em %s", (status) => {
    expect(shouldRedirectToFirstAgent(gate({ session: { status, completedAt: null } }))).toBe(true);
  });

  it("uma vez por sessão de navegação: com o cookie, não leva de novo (e /primeiro-agente não volta para si)", () => {
    expect(shouldRedirectToFirstAgent(gate({ seen: true }))).toBe(false);
  });

  it("não leva depois de ativar nem de 'Conectar depois'", () => {
    expect(shouldRedirectToFirstAgent(gate({ session: { status: "ativo", completedAt: new Date() } }))).toBe(false);
    expect(shouldRedirectToFirstAgent(gate({ session: { status: "conectando", completedAt: new Date() } }))).toBe(false);
  });

  it("não leva com a descoberta em andamento (quem decide é /onboarding) nem sem sessão", () => {
    expect(shouldRedirectToFirstAgent(gate({ onboardingCompleted: false, session: { status: "coletando", completedAt: null } }))).toBe(false);
    expect(shouldRedirectToFirstAgent(gate({ session: { status: "coletando", completedAt: null } }))).toBe(false);
    expect(shouldRedirectToFirstAgent(gate({ session: null }))).toBe(false);
  });

  it("só para quem gerencia a conta e não é só afiliado", () => {
    expect(shouldRedirectToFirstAgent(gate({ canManageAccount: false }))).toBe(false);
    expect(shouldRedirectToFirstAgent(gate({ affiliateOnly: true }))).toBe(false);
  });
});

describe("firstAgentPending", () => {
  it("é falso sem sessão", () => expect(firstAgentPending(null)).toBe(false));
});
