import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const db = vi.hoisted(() => ({
  aiUsageDaily: { upsert: vi.fn() },
  aiTenantUsageDaily: { upsert: vi.fn(), aggregate: vi.fn(), groupBy: vi.fn() },
  tenant: { findMany: vi.fn() },
}));
const llm = vi.hoisted(() => ({
  chain: [{ model: { id: "m", label: "Modelo", provider: "custom" }, credentialId: null }],
  complete: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/ai", async () => ({
  ...(await import("@/modules/ai/types")),
  getUsableChain: async () => llm.chain,
  resolveSecret: async () => "chave",
  createProvider: () => ({ provider: "custom", isConfigured: () => true, complete: llm.complete }),
}));

import { ClientCosts } from "@/app/(admin)/admin/configuracoes/modelos-de-ia/ClientCosts";
import { loadAiCosts } from "@/modules/admin/ai-cost";
import { flowDeps } from "@/modules/agent-assistant/flow/deps";
import { callJson } from "@/modules/agent-builder/llm";
import { completeBackgroundText } from "@/modules/agent-engine/summary";
import { newLoopState, runToolLoop } from "@/modules/agent-engine/tool-loop";
import type { ToolContext } from "@/modules/agent-engine/tools";
import { usageByTenant, usageCountedFrom, usageOfTenant } from "@/modules/ai/tenant-usage";
import type { ChainStep, LlmMessage } from "@/modules/ai";
import { recordUsage } from "@/modules/ai/usage";
import { completeOnboarding } from "@/modules/onboarding-chat/llm";

const now = new Date("2026-12-24T15:00:00Z");
const windowStart = new Date("2026-11-25T00:00:00Z");
const usage = { promptTokens: 100, completionTokens: 20, totalTokens: 120, costMicros: 27 };

beforeEach(() => {
  vi.resetAllMocks();
  db.aiUsageDaily.upsert.mockResolvedValue({});
  db.aiTenantUsageDaily.upsert.mockResolvedValue({});
  llm.complete.mockResolvedValue({ content: "{}", toolCalls: [], usage });
});

describe("gravação do gasto", () => {
  it("soma os mesmos números no total da plataforma e na conta do cliente", async () => {
    await recordUsage("custom", usage, "clinica-1");
    const total = db.aiUsageDaily.upsert.mock.calls[0]![0];
    const own = db.aiTenantUsageDaily.upsert.mock.calls[0]![0];
    expect(total.create).toMatchObject({ provider: "custom", requests: 1, costedTokens: 120, ...usage });
    expect(own.create).toEqual({ tenantId: "clinica-1", ...total.create });
    expect(own.update).toEqual(total.update);
    expect(own.where).toEqual({ tenantId_day_provider: { tenantId: "clinica-1", day: total.create.day, provider: "custom" } });
  });

  it("teste do admin entra só no total, e resposta sem consumo informado não grava nada", async () => {
    await recordUsage("custom", usage, null);
    await recordUsage("custom", undefined, "clinica-1");
    expect(db.aiUsageDaily.upsert).toHaveBeenCalledTimes(1);
    expect(db.aiTenantUsageDaily.upsert).not.toHaveBeenCalled();
  });

  it("provedor sem preço conhecido soma tokens, mas não os dá como custeados", async () => {
    await recordUsage("groq", { promptTokens: 5, completionTokens: 5, totalTokens: 10 }, "clinica-1");
    expect(db.aiTenantUsageDaily.upsert.mock.calls[0]![0].create).toMatchObject({ totalTokens: 10, costMicros: 0, costedTokens: 0 });
  });

  const messages: LlmMessage[] = [{ role: "user", content: "oi" }];
  const chain = llm.chain as unknown as ChainStep[];
  it.each<[string, () => Promise<unknown>]>([
    ["atendimento", () => runToolLoop({ systemPrompt: "", messages, toolSchemas: [], chain, ctx: { tenantId: "clinica-1" } as ToolContext }, newLoopState())],
    ["resumo, follow-up e pesquisa", () => completeBackgroundText(messages, "clinica-1")],
    ["onboarding e assistente", () => completeOnboarding(messages, [], "clinica-1")],
    ["pergunta do teste rápido", () => flowDeps.generateSituation("clinica-1", "atende e agenda")],
    ["montagem do prompt", () => callJson("sistema", "pedido", z.object({}), "clinica-1")],
  ])("%s: o gasto vai para a conta que usou a IA", async (_name, call) => {
    await call();
    expect(llm.complete).toHaveBeenCalledTimes(1);
    expect(db.aiTenantUsageDaily.upsert.mock.calls.map(([args]) => args.create.tenantId)).toEqual(["clinica-1"]);
  });
});

describe("leitura do gasto", () => {
  const sums = (totalTokens: number | null, costMicros: number | null, costedTokens: number | null) => ({ _sum: { totalTokens, costMicros, costedTokens } });

  it("ordena pelo gasto e deixa por último quem só usou provedor sem preço", async () => {
    db.aiTenantUsageDaily.groupBy.mockResolvedValue([
      { tenantId: "sem-preco", ...sums(9_000, 0, 0) },
      { tenantId: "menor", ...sums(100, 10, 100) },
      { tenantId: "maior", ...sums(500, 90, 400) },
    ]);
    expect(await usageByTenant(now)).toEqual([
      { tenantId: "maior", tokens: 500, costMicros: 90 },
      { tenantId: "menor", tokens: 100, costMicros: 10 },
      { tenantId: "sem-preco", tokens: 9_000, costMicros: null },
    ]);
    expect(db.aiTenantUsageDaily.groupBy.mock.calls[0]![0].where).toEqual({ day: { gte: windowStart } });
  });

  it("a ficha lê só a própria conta, e quem não usou a IA custa zero", async () => {
    db.aiTenantUsageDaily.aggregate.mockResolvedValue(sums(null, null, null));
    expect(await usageOfTenant("clinica-1", now)).toEqual({ tokens: 0, costMicros: 0 });
    expect(db.aiTenantUsageDaily.aggregate.mock.calls[0]![0].where).toEqual({ tenantId: "clinica-1", day: { gte: windowStart } });
  });

  it("avisa quando começou a contar só enquanto isso corta os 30 dias", async () => {
    const startedOn = (day: Date | null) => {
      db.aiTenantUsageDaily.aggregate.mockResolvedValue({ _min: { day } });
      return usageCountedFrom(now);
    };
    expect(await startedOn(null)).toBeNull();
    expect(await startedOn(new Date("2026-12-24T00:00:00Z"))).toBe("2026-12-24");
    expect(await startedOn(windowStart)).toBeNull();
    expect(await startedOn(new Date("2026-06-01T00:00:00Z"))).toBeNull();
  });

  it("junta o nome e o que cada cliente paga hoje, sem perder a ordem", async () => {
    db.aiTenantUsageDaily.groupBy.mockResolvedValue([{ tenantId: "a", ...sums(100, 10, 100) }, { tenantId: "b", ...sums(500, 90, 500) }]);
    db.aiTenantUsageDaily.aggregate.mockResolvedValue({ _min: { day: new Date("2026-12-24T00:00:00Z") } });
    db.tenant.findMany.mockResolvedValue([
      { id: "a", name: "Conta A", planKey: "FREE", priceCentsOverride: null, prices: [], profile: null },
      { id: "b", name: "Conta B", planKey: "FREE", priceCentsOverride: null, profile: { tradeName: "Clínica B" },
        prices: [{ priceCents: 90_000, startsOn: "2026-01-01" }, { priceCents: 120_000, startsOn: "2027-01-01" }] },
    ]);
    expect(await loadAiCosts(now)).toEqual({
      countedFrom: "2026-12-24",
      clients: [
        { id: "b", name: "Clínica B", priceCents: 90_000, tokens: 500, costMicros: 90 },
        { id: "a", name: "Conta A", priceCents: 0, tokens: 100, costMicros: 10 },
      ],
    });
  });

  it("a tela mostra custo, tokens e valor pago, leva à ficha e diz desde quando conta", () => {
    // O Intl separa o símbolo do valor com um espaço que não quebra linha.
    const render = (props: Parameters<typeof ClientCosts>[0]) => renderToStaticMarkup(createElement(ClientCosts, props)).replace(/\u00a0/g, " ");
    const html = render({ countedFrom: "2026-12-24", clients: [
      { id: "b", name: "Clínica B", priceCents: 90_000, tokens: 1_250_000, costMicros: 420_000 },
      { id: "a", name: "Conta A", priceCents: 0, tokens: 900, costMicros: null },
    ] });
    expect(html.match(/<t[hd][^>]*>.*?<\/t[hd]>/g)!.map((cell) => cell.replace(/<[^>]+>/g, ""))).toEqual([
      "Cliente", "Custo de IA", "Tokens", "Paga hoje",
      "Clínica B", "US$ 0,42", "1,3 mi", "R$ 900,00",
      "Conta A", "Sem preço", "900", "R$ 0,00",
    ]);
    expect(html).toContain('href="/admin/clientes/b?secao=plano"');
    expect(html).toContain("começou em 24/12/2026");
    const empty = render({ countedFrom: null, clients: [] });
    expect(empty).toContain("a partir da próxima resposta da IA");
    expect(empty).not.toContain("<table");
  });
});
