import { describe, expect, it } from "vitest";
import { broadcastCostText } from "@/modules/broadcasts/cost-label";
import type { BroadcastCost } from "@/modules/broadcasts/cost";

const cost = (o: Partial<BroadcastCost>): BroadcastCost => ({
  campaignId: "c", costCents: 0, testCents: 0, sent: 0, delivered: 0, uncosted: 0, tests: 0, ...o,
});
const norm = (s: string | null) => s?.replace(/\u00a0/g, " ") ?? null;
const text = (c: BroadcastCost | undefined, status: string) => norm(broadcastCostText(c, status));

describe("texto do custo", () => {
  it("todas as entregas com custo", () =>
    expect(text(cost({ sent: 200, delivered: 200, costCents: 6434 }), "completed")).toBe("R$ 64,34"));
  it("envio em andamento", () => {
    expect(text(cost({ sent: 40, delivered: 40, costCents: 1287 }), "queued")).toBe("R$ 12,87 até agora");
    expect(text(cost({ costCents: 100 }), "paused")).toBe("R$ 1,00 até agora");
  });
  it("enviado sem confirmação de entrega", () =>
    expect(text(cost({ sent: 10 }), "completed")).toBe("Aguardando entrega"));
  it("nenhuma mensagem entregue", () => {
    expect(text(cost({}), "completed")).toBe("R$ 0,00");
    expect(text(undefined, "cancelled")).toBe("R$ 0,00");
  });
  it("disparo anterior: todas sem custo", () =>
    expect(text(cost({ sent: 5, delivered: 5, uncosted: 5 }), "completed")).toBe("Sem custo registrado"));
  it("só parte com custo", () => {
    expect(text(cost({ sent: 50, delivered: 50, uncosted: 12, costCents: 4000 }), "completed")).toBe(
      "R$ 40,00 · 12 entregas sem custo registrado",
    );
    expect(text(cost({ sent: 3, delivered: 3, uncosted: 1, costCents: 7 }), "completed")).toBe(
      "R$ 0,07 · 1 entrega sem custo registrado",
    );
  });
  it("rascunho sem teste não mostra custo", () => {
    expect(broadcastCostText(undefined, "draft")).toBeNull();
    expect(broadcastCostText(cost({}), "draft")).toBeNull();
  });
  it("rascunho com teste mostra só o gasto de teste", () =>
    expect(text(cost({ tests: 2, testCents: 64 }), "draft")).toBe("R$ 0,64 em testes"));
});
