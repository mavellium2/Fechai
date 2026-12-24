import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ tenant: { findMany: vi.fn(), findFirst: vi.fn() }, knowledgeGap: { groupBy: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { EMPTY_ACCOUNT_FILTERS, accountTotals, visibleAccounts, type AccountFilters, type AccountRow } from "@/app/(admin)/admin/perguntas/account-list";
import { findGapAccount, listGapAccounts } from "@/modules/knowledge-gaps/accounts";

const row = (name: string, responders: AccountRow["responders"], open: number, oldestAskedAt: string | null = null, questions: string[] = []): AccountRow => ({
  id: name, name, responders, open, oldestAskedAt,
  questions: questions.map((question) => ({ id: question, question, agentName: "Sofia", askedCount: 1, waiting: "ontem", hasDraft: false })),
});
const rows = [
  row("Zeta", "clinic", 0), row("Ágil", "clinic", 5, "2026-12-20", ["Aceita convênio?", "Tem estacionamento?"]),
  row("Beta", "mavellium", 0), row("Lumina", "both", 1, "2026-12-10", ["Faz clareamento?"]),
];
const names = (filters: Partial<AccountFilters>) => visibleAccounts(rows, { ...EMPTY_ACCOUNT_FILTERS, ...filters }).map((item) => item.name);

describe("lista de Perguntas no admin", () => {
  it("põe primeiro quem espera a Mavellium, depois a maior fila, e no fim quem não tem pergunta", () => {
    expect(names({})).toEqual(["Lumina", "Ágil", "Beta", "Zeta"]);
  });

  it("ordena por quantidade, por espera e por nome", () => {
    expect(names({ sort: "questions_desc" })).toEqual(["Ágil", "Lumina", "Beta", "Zeta"]);
    expect(names({ sort: "oldest" })).toEqual(["Lumina", "Ágil", "Beta", "Zeta"]);
    expect(names({ sort: "name_asc" })).toEqual(["Ágil", "Beta", "Lumina", "Zeta"]);
  });

  it("filtra por situação", () => {
    expect(names({ situation: "open" })).toEqual(["Lumina", "Ágil"]);
    expect(names({ situation: "mavellium" })).toEqual(["Lumina", "Beta"]);
  });

  it("busca sem acento: pela pergunta mostra só ela, pela empresa mostra todas", () => {
    const find = (search: string) => visibleAccounts(rows, { ...EMPTY_ACCOUNT_FILTERS, search }).map((item) => [item.name, item.questions.length]);
    expect(find("convenio")).toEqual([["Ágil", 1]]);
    expect(find("agil")).toEqual([["Ágil", 2]]);
    expect(find("nada disso")).toEqual([]);
  });

  it("soma o que espera e o que depende da Mavellium", () => {
    expect(accountTotals(rows)).toEqual({ open: 6, companies: 2, mavellium: 1 });
  });
});

describe("filas por conta", () => {
  beforeEach(() => vi.clearAllMocks());
  const asked = new Date("2026-12-20T12:00:00Z");

  it("junta o total à conta ativa e mascara nome e telefone de todos os contatos do assunto", async () => {
    const lead = (name: string, phone: string) => ({ conversation: { lead: { name, phone } } });
    db.tenant.findMany.mockResolvedValue([
      { id: "a", name: "A", knowledgeGapSettings: null, knowledgeGaps: [] },
      { id: "b", name: "B", knowledgeGapSettings: { responders: "both" }, knowledgeGaps: [
        { id: "g", question: "Maria e Joana, 14997631563, podem ir juntas?", askedCount: 2, firstAskedAt: asked, draftAnswer: "Sim", agent: null, occurrences: [lead("Joana Reis", "5514997631563"), lead("Maria Luz", "5514900000000")] },
      ] },
    ]);
    db.knowledgeGap.groupBy.mockResolvedValue([{ tenantId: "b", _count: { _all: 7 }, _min: { firstAskedAt: asked } }, { tenantId: "inativa", _count: { _all: 9 }, _min: { firstAskedAt: asked } }]);
    const [a, b] = await listGapAccounts();
    expect(a).toEqual({ id: "a", name: "A", responders: "clinic", open: 0, oldestAskedAt: null, questions: [] });
    expect(b).toMatchObject({ responders: "both", open: 7, oldestAskedAt: asked, questions: [{ id: "g", agentName: null, askedCount: 2, hasDraft: true }] });
    expect(b.questions[0].question).not.toMatch(/Maria|Joana|1563/);
    expect(b.questions[0]).not.toHaveProperty("occurrences");
  });

  it("não abre a fila de conta que não está ativa", async () => {
    db.tenant.findFirst.mockResolvedValue(null);
    expect(await findGapAccount("x")).toBeNull();
    expect(db.tenant.findFirst.mock.calls[0][0].where).toEqual({ id: "x", status: "active" });
  });
});
