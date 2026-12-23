import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BusinessFacts } from "@/modules/business-profile/types";
import { clinicBrief, field } from "./agent-builder-helpers";

const m = vi.hoisted(() => ({ facts: vi.fn(), profile: vi.fn(), log: vi.fn(), brief: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { tenantAction: { findMany: async () => [] } } }));
vi.mock("@/modules/business-profile/service", () => ({ getBusinessFacts: m.facts }));
vi.mock("@/modules/agent-profile/service", () => ({ getProfile: m.profile }));
vi.mock("@/modules/agent-brief/service", () => ({ agentBriefService: { getBrief: m.brief } }));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: m.log }));
vi.mock("@/modules/agent-engine/knowledge-context", () => ({ retrieveContext: async () => undefined }));
vi.mock("@/modules/crm/conversation", () => ({ getRecentMessages: async () => [] }));
vi.mock("@/modules/crm/handoff-notice", () => ({ autoReturnTurnInstruction: async () => "" }));
vi.mock("@/modules/crm/no-show-turn", () => ({ reasonTool: {}, recoveryTurn: async () => null }));
vi.mock("@/modules/crm/variables", async (original) => ({
  ...await original<typeof import("@/modules/crm/variables")>(),
  loadConversationVariables: async () => ({}), loadEditedVariableKeys: async () => [],
}));

import { loadTurnContext, type TurnScope } from "@/modules/agent-engine/turn-context";

const facts: BusinessFacts = { address: null, services: [{ name: "Limpeza", priceCents: 15000 }], payment: [], insurances: [], businessHours: {} };
const scope = (): TurnScope => ({
  input: { tenantId: "t", conversationId: "c", leadId: "l", userMessage: "oi" } as TurnScope["input"],
  agent: { id: "a", systemPrompt: "P", voicePrompt: "", speakReplies: false, voiceId: null, variableDefinitions: [], noShowConfig: null } as unknown as TurnScope["agent"],
  isTest: true, leadCampaign: null,
});

/** Regra de preço do turno: a ficha do agente (B5) vale; sem ela, a ficha da conta. */
describe("preço no turno: brief.pricePolicy antes da ficha da conta", () => {
  beforeEach(() => { vi.clearAllMocks(); m.facts.mockResolvedValue(facts); m.profile.mockResolvedValue({ values: { canQuotePrice: "nao" } }); });

  it("valor: mostra o preço mesmo com a ficha dizendo não", async () => {
    m.brief.mockResolvedValue(clinicBrief({ pricePolicy: field("valor") }));
    expect((await loadTurnContext(scope())).companyFacts).toMatch(/Limpeza \(R\$.*150,00\)/);
  });
  it("a_partir_de e depende: 'a partir de'; nao_fala: sem preço", async () => {
    m.brief.mockResolvedValue(clinicBrief({ pricePolicy: field("depende") }));
    expect((await loadTurnContext(scope())).companyFacts).toContain("a partir de");
    m.profile.mockResolvedValue({ values: { canQuotePrice: "sim" } });
    m.brief.mockResolvedValue(clinicBrief({ pricePolicy: field("nao_fala") }));
    expect((await loadTurnContext(scope())).companyFacts).not.toMatch(/R\$/);
  });
  it("sem política no brief (vazio ou pulada) ou brief ilegível: vale a ficha da conta", async () => {
    m.profile.mockResolvedValue({ values: { canQuotePrice: "sim" } });
    m.brief.mockResolvedValue(clinicBrief({ pricePolicy: field(null, "vazio") }));
    expect((await loadTurnContext(scope())).companyFacts).toMatch(/R\$/);
    m.brief.mockRejectedValue(new Error("db"));
    expect((await loadTurnContext(scope())).companyFacts).toMatch(/R\$/);
    m.profile.mockRejectedValue(new Error("db"));
    expect((await loadTurnContext(scope())).companyFacts).not.toMatch(/R\$/);
  });
});
