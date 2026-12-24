import { describe, expect, it } from "vitest";
import { EMPTY_AGENT_FILTERS, NO_SEGMENT, groupAgentsByClient } from "@/app/(admin)/admin/agentes/_components/agent-list";
import { EMPTY_GRAPH_FILTERS, buildGraphView, entryCount, timelineStops, withFound } from "@/app/(admin)/admin/agentes/_components/neural-map/graph-filter";
import { MAX_ZOOM, fitCamera, toScreen, toWorld, zoomAt } from "@/app/(admin)/admin/agentes/_components/neural-map/map-camera";
import { MAX_PER_CATEGORY, curveBetween, itemRadius, layoutMap, nearestItem, pointOn, type MapMode } from "@/app/(admin)/admin/agentes/_components/neural-map/map-layout";
import { axisScale, evolutionRows, evolutionSummary, monthKeyOf } from "@/app/(admin)/admin/agentes/_components/neural-map/evolution-chart";
import { needsAttention } from "@/app/(admin)/admin/agentes/_components/neural-map/map-groups";
import { pickRoute, signalRoutes } from "@/app/(admin)/admin/agentes/_components/neural-map/map-signals";
import { planPage, CATEGORY_PAGE_SIZE } from "@/modules/agent-intelligence/category-pages";
import { LEARNING_PAGE_SIZE, countLearnings, pageLearnings, topLabels, type LearningRef } from "@/modules/agent-intelligence/learning-feed";
import { readableValues } from "@/modules/agent-intelligence/readable-values";
import { monthlySeries } from "@/modules/agent-intelligence/graph-builder";
import { NEURAL_CATEGORIES, type AdminAgentFleetItem, type NeuralEdge, type NeuralNode } from "@/modules/agent-intelligence/types";

function node(id: string, over: Partial<NeuralNode> = {}): NeuralNode {
  return { id, kind: "item", categoryId: "knowledge", label: id, privacyScope: "reusable", clonable: true, tenantId: "t1", tenantName: "Clínica", ...over };
}
const core = node("core:a", { kind: "core", categoryId: "core" });
const knowledge = node("cat:knowledge", { kind: "category" });
const rules = node("cat:rules", { kind: "category", categoryId: "rules" });
const price = node("preco", { label: "Tabela de preços", createdAt: "2026-05-10T12:00:00.000Z" });
const hours = node("horario", { label: "Horário", privacyScope: "company_private", createdAt: "2026-06-20T12:00:00.000Z" });
const edges: NeuralEdge[] = [
  { id: "1", source: "cat:knowledge", target: "preco", kind: "hierarchy" },
  { id: "2", source: "cat:knowledge", target: "horario", kind: "hierarchy" },
];
const graph = { nodes: [core, knowledge, rules, price, hours], edges };

describe("filtro do mapa do agente", () => {
  it("sem filtro mostra tudo e não esmaece nada", () => {
    const view = buildGraphView(graph, EMPTY_GRAPH_FILTERS);
    expect(view.matchedIds).toBeNull();
    expect(view.matchCount).toBe(2);
    expect(view.entries.map((entry) => entry.category.id)).toEqual(["rules", "knowledge"]);
  });

  it("busca sem acento e destaca a categoria do item achado", () => {
    const view = buildGraphView(graph, { ...EMPTY_GRAPH_FILTERS, search: "PRECOS" });
    expect([...view.matchedIds!].sort()).toEqual(["cat:knowledge", "core:a", "preco"]);
    expect(view.entries.map((entry) => entry.items.map((item) => item.id))).toEqual([["preco"]]);
  });

  it("filtra por privacidade e por data de entrada", () => {
    expect(buildGraphView(graph, { ...EMPTY_GRAPH_FILTERS, scope: "company_private" }).matchCount).toBe(1);
    const now = Date.parse("2026-06-25T12:00:00.000Z");
    expect(buildGraphView(graph, { ...EMPTY_GRAPH_FILTERS, days: "7" }, now).entries[0].items.map((item) => item.id)).toEqual(["horario"]);
  });

  it("voltar no tempo tira o item e as conexões dele", () => {
    const view = buildGraphView(graph, { ...EMPTY_GRAPH_FILTERS, cutoff: "2026-05-31T00:00:00.000Z" });
    expect(view.nodes.map((item) => item.id)).not.toContain("horario");
    expect(view.edges.map((edge) => edge.id)).toEqual(["1"]);
  });

  it("junta o que a busca achou no servidor, mesmo quando o termo está só no texto do documento", () => {
    const hit = node("contrato", { label: "Contrato" });
    const all = withFound(graph, { nodes: [hit, price], edges: [{ id: "3", source: "cat:knowledge", target: "contrato", kind: "hierarchy" }] });
    expect(all.nodes).toHaveLength(graph.nodes.length + 1);
    const view = buildGraphView(all, { ...EMPTY_GRAPH_FILTERS, search: "multa" }, undefined, new Set(["contrato"]));
    expect(view.entries.flatMap((entry) => entry.items.map((item) => item.id))).toEqual(["contrato"]);
    expect(withFound(graph, null)).toBe(graph);
  });

  it("junta em uma parada só o que entrou no mesmo dia", () => {
    const later = node("tarde", { createdAt: "2026-05-10T18:00:00.000Z" });
    expect(timelineStops([price, later, hours, node("sem-data")])).toEqual(["2026-05-10T18:00:00.000Z", "2026-06-20T12:00:00.000Z"]);
  });
});

describe("desenho do mapa", () => {
  const hub = (categoryId: NeuralNode["categoryId"]) => node(`cat:${categoryId}`, { kind: "category", categoryId });
  const items = (categoryId: NeuralNode["categoryId"], count: number) => Array.from({ length: count }, (_, index) => node(`${categoryId}-${index}`, { categoryId, createdAt: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(), usageCount: count - index }));
  const nodes = [core, ...NEURAL_CATEGORIES.map((category) => hub(category.id)), ...items("knowledge", 200), ...items("rules", 12), ...items("tools", 5), ...items("evolution", 24), ...items("integrations", 3)];
  const modes: MapMode[] = ["rede", "arquitetura", "tempo"];

  it.each(modes.flatMap((mode) => [[mode, false], [mode, true]] as const))("na visão %s (em pé: %s) tudo cabe na tela, em qualquer tamanho", (mode, portrait) => {
    const layout = layoutMap(nodes, mode, portrait);
    for (const size of [{ width: 360, height: 480 }, { width: 760, height: 430 }, { width: 1900, height: 900 }]) {
      const camera = fitCamera(layout.bounds, size);
      for (const placed of layout.byId.values()) {
        const at = toScreen(camera, size, placed);
        expect(at.x).toBeGreaterThanOrEqual(0);
        expect(at.x).toBeLessThanOrEqual(size.width);
        expect(at.y).toBeGreaterThanOrEqual(0);
        expect(at.y).toBeLessThanOrEqual(size.height);
      }
    }
  });

  it("na rede, um grupo nunca encosta no outro nem no agente", () => {
    for (const portrait of [false, true]) {
      const { hubs, core: center } = layoutMap(nodes, "rede", portrait);
      hubs.forEach((a, index) => {
        expect(Math.hypot(a.x - center!.x, a.y - center!.y)).toBeGreaterThan(a.reach + center!.r);
        for (const b of hubs.slice(index + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.reach + b.reach);
      });
    }
  });

  it("limita o grupo gigante e fica com os itens mais usados", () => {
    const shown = layoutMap(nodes, "rede").items.filter((item) => item.categoryId === "knowledge").map((item) => item.id);
    expect(shown).toHaveLength(MAX_PER_CATEGORY);
    expect(shown[0]).toBe("knowledge-0");
    expect(shown).not.toContain("knowledge-199");
  });

  it("na visão de tempo, o que entrou depois fica à direita", () => {
    const { byId } = layoutMap(nodes, "tempo");
    expect(byId.get("evolution-20")!.x).toBeGreaterThan(byId.get("evolution-2")!.x);
  });

  it("aumenta com o uso, mas com limite", () => {
    expect(itemRadius(0)).toBeLessThan(itemRadius(10));
    expect(itemRadius(10)).toBeLessThan(itemRadius(200));
    expect(itemRadius(9_000_000)).toBeLessThanOrEqual(8);
  });

  it("acha o item mais perto do dedo e ignora o que está escondido", () => {
    const layout = layoutMap([core, knowledge, price, hours], "rede");
    const [first, second] = layout.items;
    expect(nearestItem(layout, { x: first.x + 2, y: first.y - 2 }, 14)?.id).toBe(first.id);
    expect(nearestItem(layout, { x: first.x, y: first.y }, 200, (id) => id !== first.id)?.id).toBe(second.id);
    expect(nearestItem(layout, { x: first.x + 900, y: first.y }, 14)).toBeNull();
  });

  it("aproxima sem tirar do lugar o que está sob o cursor, dentro dos limites", () => {
    const size = { width: 800, height: 500 };
    const fit = fitCamera({ x: -400, y: -250, width: 800, height: 500 }, size);
    const at = { x: 130, y: 90 };
    const next = zoomAt(fit, size, at, 1.8, fit);
    expect(toWorld(next, size, at).x).toBeCloseTo(toWorld(fit, size, at).x);
    expect(toWorld(next, size, at).y).toBeCloseTo(toWorld(fit, size, at).y);
    expect(zoomAt(fit, size, at, 999, fit).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(fit, size, at, 0.0001, fit).zoom).toBeLessThan(fit.zoom);
  });

  it("a ligação começa e termina nos dois itens", () => {
    for (const mode of modes) {
      const curve = curveBetween(mode, { x: 0, y: 0 }, { x: 100, y: 40 }, { x: 50, y: 200 }, true);
      expect(pointOn(curve, 0)).toEqual({ x: 0, y: 0 });
      expect(pointOn(curve, 1)).toEqual({ x: 100, y: 40 });
    }
  });

  it("manda mais sinais para a parte mais usada", () => {
    const routes = signalRoutes(layoutMap(nodes, "rede"), []);
    expect(routes).toHaveLength(NEURAL_CATEGORIES.length);
    const heaviest = routes.reduce((best, route) => (route.weight > best.weight ? route : best));
    expect(heaviest.weight).toBeCloseTo(1 + Math.log2(1 + (200 * 201) / 2 - ((140 * 141) / 2)));
    expect(pickRoute(routes, 0)).toBe(routes[0]);
    expect(pickRoute(routes, 1)).toBe(routes.at(-1));
  });

  it("marca só o que alguém precisa resolver", () => {
    expect(["open", "failed", "disconnected", "ready", "answered", undefined].map((status) => needsAttention({ status }))).toEqual([true, true, true, false, false, false]);
  });

  it("conta o total real da parte e, com filtro, só o que passou", () => {
    const entry = { category: { id: "knowledge" } as never, node: node("cat", { totalChildren: 312 }), items: [price, hours] };
    expect([entryCount(entry, false), entryCount(entry, true), entryCount(undefined, false)]).toEqual([312, 2, 0]);
  });
});

describe("carregar mais itens de uma parte", () => {
  it("termina os documentos antes das perguntas ensinadas e não pula nenhum", () => {
    // 24 documentos e 12 perguntas já no mapa, de 40 e 30: contar tudo junto pularia 12 documentos.
    expect(planPage({ first: 24, second: 12 }, [40, 30])).toEqual([{ source: 0, skip: 24, take: 16 }, { source: 1, skip: 12, take: 4 }]);
    expect(planPage({ first: 40, second: 30 }, [40, 30])).toEqual([]);
    expect(planPage({ first: 24, second: 0 }, [900])).toEqual([{ source: 0, skip: 24, take: CATEGORY_PAGE_SIZE }]);
  });
});

describe("lista do que o agente aprendeu", () => {
  const index: LearningRef[] = Array.from({ length: 137 }, (_, i) => ({ kind: i % 3 === 0 ? "open" : "answered", id: `g${String(i).padStart(3, "0")}`, at: new Date(Date.UTC(2026, 0, 1 + (i % 40))) }));

  it("passa por todos os itens, sem repetir nem pular", () => {
    const seen: string[] = [];
    for (let offset: number | null = 0; offset !== null; ) {
      const page: ReturnType<typeof pageLearnings> = pageLearnings(index, null, offset);
      seen.push(...page.refs.map((ref) => ref.id));
      offset = page.nextOffset;
    }
    expect(seen).toHaveLength(137);
    expect(new Set(seen).size).toBe(137);
  });

  it("filtra por tipo com a contagem de tudo", () => {
    expect(countLearnings(index).open).toBe(46);
    expect(pageLearnings(index, "open", 40)).toMatchObject({ nextOffset: null, refs: { length: 6 } });
    expect(pageLearnings(index, null, Number.NaN).refs).toHaveLength(LEARNING_PAGE_SIZE);
  });

  it("junta o mesmo assunto escrito com espaço sobrando", () => {
    expect(topLabels([{ label: "Implante ", count: 3 }, { label: "Implante", count: 2 }, { label: null, count: 9 }, { label: "Lente", count: 4 }])).toEqual([{ label: "Implante", count: 5 }, { label: "Lente", count: 4 }]);
  });
});

describe("dado do sistema escrito como texto", () => {
  it("troca chave por nome, liga e desliga por sim e não, e some com o vazio", () => {
    expect(readableValues({ persona: { tone: "consultivo", offer: "" }, enabled: false, reusable: true, sentAt_day: 3 })).toEqual(["Tom de voz: consultivo", "Ligado: não", "Liberado para cópias: sim", "Sent at day: 3"]);
    expect(readableValues(null)).toEqual([]);
  });
});

describe("atividade por mês", () => {
  const day = (iso: string) => new Date(iso);

  it("conta tudo, preenche mês parado e vira o ano", () => {
    const series = monthlySeries({ knowledge: [day("2025-11-10T12:00:00Z"), day("2025-11-11T12:00:00Z")], learnings: [day("2026-01-05T12:00:00Z")], changes: [] });
    expect(series.map((point) => [point.label, point.knowledgeAdded, point.learningsConsolidated, point.cumulativeKnowledge])).toEqual([["11/25", 2, 0, 2], ["12/25", 0, 0, 2], ["01/26", 0, 1, 3]]);
  });

  it("usa o mês de Brasília, não o de Londres", () => {
    expect(monthlySeries({ knowledge: [day("2026-07-01T01:00:00Z")], learnings: [], changes: [] })[0].periodKey).toBe("2026-06");
  });

  it("sem atividade não inventa mês", () => {
    expect(monthlySeries({ knowledge: [], learnings: [], changes: [] })).toEqual([]);
  });

  it("vai até o mês atual quando o agente parou de mudar", () => {
    const dates = { knowledge: [day("2026-09-10T12:00:00Z")], learnings: [], changes: [] };
    expect(monthlySeries(dates, day("2026-11-02T12:00:00Z")).map((point) => point.periodKey)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(monthlySeries(dates, day("2026-08-02T12:00:00Z")).map((point) => point.periodKey)).toEqual(["2026-09"]);
  });
});

describe("gráfico de evolução", () => {
  const point = (periodKey: string, knowledgeAdded: number, learningsConsolidated: number, configChanges: number) => ({ periodKey, label: periodKey, knowledgeAdded, learningsConsolidated, configChanges, cumulativeKnowledge: 0 });
  const points = [point("2026-10", 2, 1, 1), point("2026-11", 2, 2, 2), point("2026-12", 0, 1, 3)];
  const none = new Set<never>();

  it("eixo inteiro, perto do pico e com até seis linhas", () => {
    expect(axisScale(6)).toEqual({ max: 6, ticks: [0, 2, 4, 6] });
    expect(axisScale(0)).toEqual({ max: 1, ticks: [0, 1] });
    expect(axisScale(4006).max).toBe(5000);
    for (let peak = 1; peak < 3000; peak++) {
      const { max, ticks } = axisScale(peak);
      expect(max >= peak && ticks.length <= 6 && ticks.every(Number.isInteger)).toBe(true);
    }
  });

  it("acumula desde o começo, mesmo mostrando só 12 meses", () => {
    const long = Array.from({ length: 14 }, (_, index) => point(`${index < 12 ? 2025 : 2026}-${String((index % 12) + 1).padStart(2, "0")}`, 1, 0, 0));
    const rows = evolutionRows(long, "acumulado", none);
    expect([rows.length, rows[0].total, rows[0].previousTotal, rows[11].total]).toEqual([12, 3, 2, 14]);
  });

  it("tipo escondido sai do total e continua com o próprio valor", () => {
    const [, november] = evolutionRows(points, "mes", new Set(["configChanges" as const]));
    expect(november).toMatchObject({ total: 4, previousTotal: 3, values: [2, 2, 2] });
  });

  it("compara com o mês anterior, menos no mês em andamento", () => {
    const rows = evolutionRows(points, "mes", none);
    const note = (index: number) => evolutionSummary(rows, rows[index], "mes", "2026-12", false).note;
    expect([note(0), note(1), note(2)]).toEqual(["Primeiro mês com registro.", "2 a mais que em outubro.", "Mês em andamento."]);
    expect(evolutionSummary(rows, null, "mes", "2026-12", false)).toMatchObject({ total: 14, values: [4, 4, 6], note: "Mês mais ativo: novembro, com 6." });
  });

  it("janeiro compara com dezembro", () => {
    const rows = evolutionRows([point("2025-12", 3, 0, 0), point("2026-01", 1, 0, 0)], "mes", none);
    expect(evolutionSummary(rows, rows[1], "mes", "2026-02", false).note).toBe("2 a menos que em dezembro.");
  });

  it("acontecimento cai no mês de Brasília, como na contagem", () => {
    expect(monthKeyOf("2026-07-01T01:00:00.000Z")).toBe("2026-06");
  });
});

describe("lista de agentes por empresa", () => {
  const agent = (id: string, tenantId: string, over: Partial<AdminAgentFleetItem> = {}, counts: Partial<AdminAgentFleetItem["counts"]> = {}): AdminAgentFleetItem => ({
    id, tenantId, name: id, tenantName: tenantId, tenantSegment: null, tenantPlanKey: "pro", tenantAgentLimit: 3, tenantStatus: "active", primary: false, enabled: true, objective: "",
    createdAt: "2026-01-01", updatedAt: "2026-01-01", clonedFromAgentId: null,
    counts: { documents: 0, reusableDocuments: 0, activeActions: 0, totalActions: 0, variables: 0, conversations: 0, answeredGaps: 0, openGaps: 0, clonesOut: 0, ...counts }, ...over,
  });
  const agents = [agent("sofia", "Zeta", { objective: "Agendar avaliação" }, { openGaps: 4 }), agent("leo", "Zeta", { enabled: false }), agent("ana", "Ágil", { tenantSegment: "odontologia" })];

  it("agrupa em ordem alfabética e mantém o total real da empresa ao filtrar", () => {
    expect(groupAgentsByClient(agents, EMPTY_AGENT_FILTERS).map((group) => group.tenantName)).toEqual(["Ágil", "Zeta"]);
    const [zeta] = groupAgentsByClient(agents, { ...EMPTY_AGENT_FILTERS, status: "disabled" });
    expect([zeta.agents.length, zeta.totalAgents]).toEqual([1, 2]);
  });

  it("busca sem acento, separa quem não tem segmento e ordena por dúvidas", () => {
    expect(groupAgentsByClient(agents, { ...EMPTY_AGENT_FILTERS, search: "avaliacao" }).flatMap((group) => group.agents.map((item) => item.id))).toEqual(["sofia"]);
    expect(groupAgentsByClient(agents, { ...EMPTY_AGENT_FILTERS, segment: NO_SEGMENT }).map((group) => group.tenantName)).toEqual(["Zeta"]);
    expect(groupAgentsByClient(agents, { ...EMPTY_AGENT_FILTERS, sort: "questions_desc" })[0].tenantName).toBe("Zeta");
  });
});
