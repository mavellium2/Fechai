import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  conversation: { findFirst: vi.fn() },
  message: { count: vi.fn() },
}));
const h = vi.hoisted(() => ({ season: vi.fn(), claim: vi.fn(), should: vi.fn(), phrase: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/broadcasts/holiday-claims", () => ({ activeHolidaySeason: h.season, claimHolidayGreeting: h.claim }));
vi.mock("@/modules/broadcasts/holiday-phrase", () => ({ holidayPhrase: h.phrase, shouldAddHolidayPhrase: h.should }));

import { maybeAppendHolidayPhrase } from "@/modules/agent-engine/holiday-phrase-turn";

const holiday = { key: "ano-novo" };
const input = { tenantId: "t1", conversationId: "c1", leadId: "l1", userMessage: "obrigado!" };
const base = { input, reply: "Até logo!", toolsUsed: [] as string[], appointmentConfirmedThisTurn: false };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.season.mockResolvedValue({ holiday, year: 2026, endsAt: new Date() });
  h.claim.mockResolvedValue(true);
  h.should.mockReturnValue(true);
  h.phrase.mockReturnValue("Feliz Ano Novo!");
  db.conversation.findFirst.mockResolvedValue({ isTest: false, agentPaused: false, needsHuman: false, followUpReason: null, lead: { optOutAt: null } });
  db.message.count.mockResolvedValue(3);
});

describe("frase de Ano Novo na resposta do agente", () => {
  it("entra na mesma mensagem, em parágrafo próprio, e reserva antes de devolver", async () => {
    await expect(maybeAppendHolidayPhrase(base)).resolves.toBe("Até logo!\n\nFeliz Ano Novo!");
    expect(h.claim).toHaveBeenCalledWith({ tenantId: "t1", conversationId: "c1", leadId: "l1", holidayKey: "ano-novo", year: 2026, via: "agent" });
  });

  it("monta os fatos com a conversa lida por conta", async () => {
    await maybeAppendHolidayPhrase({ ...base, appointmentConfirmedThisTurn: true, toolsUsed: ["schedule_meeting"] });
    expect(db.conversation.findFirst.mock.calls[0][0].where).toEqual({ tenantId: "t1", id: "c1" });
    expect(h.should).toHaveBeenCalledWith({
      userMessage: "obrigado!", priorAssistantReplies: 3, appointmentConfirmedThisTurn: true, toolsUsed: ["schedule_meeting"],
      humanHandling: false, needsHuman: false, optedOut: false, stopRequested: false,
    });
  });

  it("repassa equipe atendendo, pedido de parar e opt-out", async () => {
    db.conversation.findFirst.mockResolvedValue({ isTest: false, agentPaused: true, needsHuman: true, followUpReason: "stop", lead: { optOutAt: new Date() } });
    h.should.mockReturnValue(false);
    await expect(maybeAppendHolidayPhrase(base)).resolves.toBe("Até logo!");
    expect(h.should.mock.calls[0][0]).toMatchObject({ humanHandling: true, needsHuman: true, optedOut: true, stopRequested: true });
    expect(h.claim).not.toHaveBeenCalled();
  });

  it("não entra em simulação de agenda nem em conversa de teste", async () => {
    await expect(maybeAppendHolidayPhrase({ ...base, input: { ...input, dryRunScheduling: true } })).resolves.toBe("Até logo!");
    expect(h.season).not.toHaveBeenCalled();
    db.conversation.findFirst.mockResolvedValue({ isTest: true, agentPaused: false, needsHuman: false, followUpReason: null, lead: null });
    await expect(maybeAppendHolidayPhrase(base)).resolves.toBe("Até logo!");
    expect(h.claim).not.toHaveBeenCalled();
  });

  it("não entra fora da temporada", async () => {
    h.season.mockResolvedValue(null);
    await expect(maybeAppendHolidayPhrase(base)).resolves.toBe("Até logo!");
    expect(db.conversation.findFirst).not.toHaveBeenCalled();
  });

  it("não entra quando a pessoa já recebeu (claim falso)", async () => {
    h.claim.mockResolvedValue(false);
    await expect(maybeAppendHolidayPhrase(base)).resolves.toBe("Até logo!");
  });

  it.each([
    ["temporada", () => h.season.mockRejectedValue(new Error("x"))],
    ["banco", () => db.message.count.mockRejectedValue(new Error("x"))],
    ["regra", () => h.should.mockImplementation(() => { throw new Error("x"); })],
    ["reserva", () => h.claim.mockRejectedValue(new Error("x"))],
  ])("erro em %s devolve a resposta original", async (_n, fail) => {
    fail();
    await expect(maybeAppendHolidayPhrase(base)).resolves.toBe("Até logo!");
  });
});
