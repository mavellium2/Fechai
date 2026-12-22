import { describe, expect, it } from "vitest";
import {
  agentStatusEffect,
  agentStatusLabel,
  agentStatusTitle,
  ignoreGroupsEffect,
  ignoreGroupsTitle,
  ruleScope,
} from "@/app/(dashboard)/integracoes/agent-status";

describe("textos das regras da conta", () => {
  it("rótulo do interruptor do agente", () => {
    expect(agentStatusLabel(true)).toBe("Agente respondendo");
    expect(agentStatusLabel(false)).toBe("Agente pausado");
  });

  it("escopo: todos os números ou só este", () => {
    expect(ruleScope(true)).toBe("em todos os números conectados");
    expect(ruleScope(false)).toBe("neste número");
  });

  it("título e efeito do agente", () => {
    expect(agentStatusTitle("Paula", false)).toBe("Paula está em silêncio");
    expect(agentStatusEffect(true, false)).toContain("neste número");
    expect(agentStatusEffect(false, true)).toContain("voltar a responder em todos os números conectados");
  });

  it("grupos dizem o efeito concreto", () => {
    expect(ignoreGroupsTitle(true)).toBe("Grupos ignorados");
    expect(ignoreGroupsEffect(true, false)).toContain("não responde mensagens de grupos");
    expect(ignoreGroupsEffect(false, true)).toContain("também responde");
  });
});
