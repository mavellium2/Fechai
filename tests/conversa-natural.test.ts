import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { message: { findMany: m.findMany } } }));

import { hasNumberedMenu, NATURAL_CONVERSATION_RULE, removeNumberedMenu } from "@/modules/agent-engine/natural-conversation";
import type { TurnContext, TurnScope } from "@/modules/agent-engine/turn-context";
import { buildSystemPrompt } from "@/modules/agent-engine/turn-prompt";
import { loadNaturalness, LONG_REPLY_CHARS, NATURALNESS_MESSAGE_LIMIT, summarizeNaturalness, type NaturalnessMessage } from "@/modules/reports/naturalness";
import type { ReportRange } from "@/modules/reports/service";

describe("menu numerado", () => {
  it("troca os números por marcadores e tira o pedido para digitar", () => {
    expect(removeNumberedMenu("Como posso ajudar?\n1. Implante\n2) Clareamento\n*3* - Limpeza\n\nDigite o número da opção desejada."))
      .toBe("Como posso ajudar?\n- Implante\n- Clareamento\n- Limpeza");
    expect(removeNumberedMenu("1️⃣ Manhã\n2️⃣ Tarde\nResponda com o número")).toBe("- Manhã\n- Tarde");
  });

  it("mantém o restante da linha que pedia o número", () => {
    expect(removeNumberedMenu("1. Manhã\n2. Tarde\nEscolha pelo número. Se preferir, me diga outro dia."))
      .toBe("- Manhã\n- Tarde\nSe preferir, me diga outro dia.");
  });

  it.each([
    "Temos quinta às 10:30 ou sexta às 14h. Qual prefere?",
    "10:00 livre\n11:00 livre",
    "Ficamos na Rua A, 10.\n2 quadras do banco.",
    "1. Traga um documento.",
    "2. Dois\n3. Três",
    "Me envie o número do seu telefone?",
    "- Manhã\n- Tarde",
    "26/12 - quinta\n27/12 - sexta",
  ])("não mexe em texto sem menu: %s", (text) => {
    expect(removeNumberedMenu(text)).toBe(text);
    expect(hasNumberedMenu(text)).toBe(false);
  });

  it("não apaga pedido de telefone ao lado de uma lista", () => {
    const text = "1. Manhã\n2. Tarde\nMe envie o número do seu telefone.";
    expect(removeNumberedMenu(text)).toBe("- Manhã\n- Tarde\nMe envie o número do seu telefone.");
  });

  it("reconhece o menu na mesma linha", () => {
    expect(hasNumberedMenu("Digite 1 para agendar ou 2 para valores.")).toBe(true);
  });
});

describe("regra no prompt", () => {
  it("entra depois da persona e antes da agenda", () => {
    const scope = { input: {}, agent: { systemPrompt: "PERSONA", voicePrompt: "" }, leadCampaign: null } as unknown as TurnScope;
    const turn = { scheduleContext: "AGENDA", timeContext: "DATAS", recess: {}, variableDefinitions: [], variableValues: {}, editedVariables: [] } as unknown as TurnContext;
    const prompt = buildSystemPrompt(scope, turn);
    const order = ["PERSONA", "DATAS", NATURAL_CONVERSATION_RULE, "AGENDA"].map((text) => prompt.indexOf(text));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

const agent = (content: string, conversationId = "c1"): NaturalnessMessage => ({ conversationId, role: "assistant", sentBy: "agent", content });
const contact = (content: string, conversationId = "c1"): NaturalnessMessage => ({ conversationId, role: "user", sentBy: null, content });

describe("medição", () => {
  it("conta cada sinal e a resposta sem sinal", () => {
    const summary = summarizeNaturalness([
      contact("oi"),
      agent("Oi, tudo bem? Como posso ajudar?"),
      agent("1. Manhã\n2. Tarde"),
      agent("Qual seu nome? Qual dia prefere?"),
      agent("a".repeat(LONG_REPLY_CHARS + 1)),
      agent("Há quanto tempo você pensa nesse tratamento?"),
      agent("Entendi! Há quanto tempo você pensa nesse tratamento?"),
    ]);
    expect(summary).toEqual({ replies: 6, natural: 2, signals: { menu: 1, questions: 1, long: 1, repeated: 1 }, conversations: 1, misunderstood: 0 });
  });

  it("frase igual em outra conversa, ou da equipe, não é repetição", () => {
    const text = "A avaliação é rápida e o doutor explica tudo para você.";
    const summary = summarizeNaturalness([agent(text), agent(text, "c2"), { ...agent(text), sentBy: "human" }]);
    expect(summary.replies).toBe(2);
    expect(summary.signals.repeated).toBe(0);
  });

  it.each(["Já falei que é implante", "não foi isso que eu perguntei", "vc não entendeu", "Isso é um robô?", "estou falando com robô?"])(
    "contato não entendido: %s", (text) => {
      expect(summarizeNaturalness([agent("Oi!"), contact(text), contact(text)]).misunderstood).toBe(1);
      expect(summarizeNaturalness([contact(text), agent("Oi!")]).misunderstood).toBe(0);
    });

  it.each(["já falei com a Ana ontem", "quero marcar", "é bottox?"])("não confunde: %s", (text) => {
    expect(summarizeNaturalness([agent("Oi!"), contact(text)]).misunderstood).toBe(0);
  });
});

describe("consulta", () => {
  const range = { from: new Date("2026-12-01"), to: new Date("2026-12-24") } as ReportRange;
  beforeEach(() => m.findMany.mockReset());

  it("filtra a conta, os testes e as unidades, e lê em ordem cronológica", async () => {
    m.findMany.mockResolvedValue([contact("já falei"), agent("Oi!")]);
    const data = await loadNaturalness("t1", range, { ids: ["u1"], primaryId: "u0" } as never);
    expect(data).toMatchObject({ replies: 1, misunderstood: 1, partial: false });
    const { where, take } = m.findMany.mock.calls[0][0];
    expect(where.conversation).toMatchObject({ tenantId: "t1", isTest: false });
    expect(Object.keys(where.conversation.AND[0])).not.toHaveLength(0);
    expect(take).toBe(NATURALNESS_MESSAGE_LIMIT);
  });

  it("sem resposta do agente devolve null", async () => {
    m.findMany.mockResolvedValue([contact("oi")]);
    expect(await loadNaturalness("t1", range)).toBeNull();
  });
});
