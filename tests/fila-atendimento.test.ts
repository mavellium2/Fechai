import { describe, expect, it } from "vitest";
import { serviceSituation } from "@/modules/service-queue/situation";

const base = { needsHuman: false, agentPaused: false, assignedUserId: null, closedAt: null };

describe("situação do atendimento", () => {
  it("lê quem atende dos campos do transbordo", () => {
    expect(serviceSituation(base)).toBe("ai");
    expect(serviceSituation({ ...base, needsHuman: true })).toBe("waiting");
    expect(serviceSituation({ ...base, needsHuman: true, agentPaused: true })).toBe("waiting");
    expect(serviceSituation({ ...base, agentPaused: true })).toBe("human");
    expect(serviceSituation({ ...base, assignedUserId: "u1", agentPaused: true, needsHuman: true })).toBe("human");
  });

  it("só considera encerrada a conversa sem sinal da equipe", () => {
    const closedAt = new Date();
    expect(serviceSituation({ ...base, closedAt })).toBe("closed");
    expect(serviceSituation({ ...base, closedAt, needsHuman: true })).toBe("waiting");
    expect(serviceSituation({ ...base, closedAt, agentPaused: true })).toBe("human");
  });
});
