import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const state = {
    agents: {} as Record<string, { tenantId: string; brief: unknown; personaDraft: unknown; noShowConfig: unknown }>,
    actions: [] as { key: string; config: unknown }[],
    events: [] as Record<string, unknown>[],
    niche: "odontologia" as string,
    values: {} as Record<string, unknown>,
    unconfirmed: [] as string[],
    agenda: false,
    wheres: [] as Record<string, unknown>[],
  };
  const prisma = {
    agent: {
      findFirst: async (a: { where: { id: string; tenantId: string } }) => {
        state.wheres.push(a.where);
        const row = state.agents[a.where.id];
        return row && row.tenantId === a.where.tenantId ? { id: a.where.id, ...row } : null;
      },
      updateMany: async (a: { where: { id: string; tenantId: string }; data: { brief: unknown } }) => {
        state.wheres.push(a.where);
        const row = state.agents[a.where.id];
        if (!row || row.tenantId !== a.where.tenantId) return { count: 0 };
        row.brief = JSON.parse(JSON.stringify(a.data.brief));
        return { count: 1 };
      },
    },
    tenantAction: { findMany: async (a: { where: Record<string, unknown> }) => (state.wheres.push(a.where), state.actions) },
    agentFlowEvent: { create: async (a: { data: Record<string, unknown> }) => (state.events.push(a.data), a.data) },
  };
  return { state, prisma };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/modules/agent-profile/service", () => ({
  getProfile: async () => ({ niche: db.state.niche, values: db.state.values, unconfirmed: db.state.unconfirmed }),
}));
vi.mock("@/modules/scheduling/features", () => ({
  getCalendarFeatures: async () => ({ googleEnabled: db.state.agenda, clinicorpEnabled: false, icloudEnabled: false }),
}));
vi.mock("@/modules/scheduling/google", () => ({ getCalendarIntegration: async () => ({ accountEmail: "x", syncEnabled: true }) }));
vi.mock("@/modules/scheduling/clinicorp", () => ({ getClinicorpStatus: async () => null }));
vi.mock("@/modules/scheduling/icloud", () => ({ getIcloudStatus: async () => null }));

import { agentBriefService as svc, copyBriefFrom } from "@/modules/agent-brief/service";
import { suggestFunctionByPain } from "@/modules/agent-brief/constants";
import { loadContext } from "@/modules/agent-brief/context";

const T = "t1";
const A = "a1";

const save = (code: Parameters<typeof svc.saveAnswer>[2], answer: unknown, origin: "dono" | "ia" = "dono") => svc.saveAnswer(T, A, code, answer, { origin });

beforeEach(() => {
  db.state.agents = { [A]: { tenantId: T, brief: null, personaDraft: null, noShowConfig: null }, b1: { tenantId: "t2", brief: null, personaDraft: null, noShowConfig: null } };
  db.state.actions = [];
  db.state.events = [];
  db.state.niche = "odontologia";
  db.state.values = {};
  db.state.unconfirmed = [];
  db.state.agenda = false;
  db.state.wheres = [];
});

describe("applicableQuestions", () => {
  it("segue a tabela por função", () => {
    expect(svc.applicableQuestions("atender_agendar", "odontologia")).toEqual(["B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8", "B9", "B10"]);
    expect(svc.applicableQuestions("confirmar_horarios", "outro")).toEqual(["B1", "B2", "B3", "B4", "B7", "B8", "B10"]);
    expect(svc.applicableQuestions("retomar", "outro")).toEqual(["B1", "B2", "B3", "B5", "B7", "B8", "B10"]);
    expect(svc.applicableQuestions("qualificar", "imobiliaria")).toEqual(["B1", "B2", "B3", "B5", "B6", "B7", "B8", "B9", "B10"]);
    expect(svc.applicableQuestions("curriculos", "outro")).toEqual(["B1", "B2", "B3", "B6", "B7", "B8", "B9", "B10"]);
  });
  it("campanha e outra deixam B4/B5 para as tarefas; sem função só a B1", () => {
    expect(svc.applicableQuestions("campanha", "outro")).not.toContain("B4");
    expect(svc.applicableQuestions("campanha", "outro")).toContain("B5");
    expect(svc.applicableQuestions("outra", "outro")).toEqual(["B1", "B2", "B3", "B6", "B7", "B8", "B9", "B10"]);
    expect(svc.applicableQuestions(null, "outro")).toEqual(["B1"]);
  });
  it("sugere a função pela dor", () => {
    expect(suggestFunctionByPain("odontologia", "Pacientes faltam")?.role).toBe("confirmar_horarios");
    expect(suggestFunctionByPain("imobiliaria", "corretor não dá retorno")?.role).toBe("qualificar");
    expect(suggestFunctionByPain("outro", "Não sei de onde vêm os clientes")?.note).toBe("registrando a origem");
    expect(suggestFunctionByPain("outro", "dor inventada")).toBeNull();
  });
});

describe("nextQuestion", () => {
  it("começa na B1 e avança só depois de confirmar", async () => {
    expect((await svc.nextQuestion(T, A))?.code).toBe("B1");
    await save("B1", "atender_agendar");
    expect((await svc.nextQuestion(T, A))?.code).toBe("B2");
  });
  it("pergunta de novo o que a IA só entendeu (a confirmar)", async () => {
    await save("B1", "retomar", "ia");
    expect((await svc.nextQuestion(T, A))?.code).toBe("B1");
  });
  it("sem agenda pula a B4, grava 'anotar' a confirmar e explica o limite ao tentar marcar direto", async () => {
    await save("B1", "atender_agendar");
    await save("B2", { kind: "todos" });
    await save("B3", ["Tirar dúvidas", "Marcar consultas"]);
    expect((await svc.nextQuestion(T, A))?.code).toBe("B5");
    const brief = await svc.getBrief(T, A);
    expect(brief.schedulingMode).toMatchObject({ value: "anotar", state: "a_confirmar" });
    const refused = await save("B4", "direto");
    expect(refused).toMatchObject({ ok: false });
    expect((refused as { error: string }).error).toContain("Ainda não consigo marcar direto");
  });
  it("com agenda conectada oferece a B4", async () => {
    db.state.agenda = true;
    await save("B1", "atender_agendar");
    await save("B2", { kind: "todos" });
    await save("B3", ["Tirar dúvidas"]);
    expect((await svc.nextQuestion(T, A))?.code).toBe("B4");
    expect((await save("B4", "direto")).ok).toBe(true);
  });
  it("B5 existe mesmo sem valores no Perfil e avisa que grava lá", async () => {
    await save("B1", "retomar");
    await save("B2", { kind: "todos" });
    await save("B3", ["Retomar quem parou de responder"]);
    const q = await svc.nextQuestion(T, A);
    expect(q?.code).toBe("B5");
    expect(q?.text).toContain("cadastro");
    db.state.values = { services: [{ name: "Limpeza", priceCents: 15000 }] };
    expect((await svc.nextQuestion(T, A))?.text).not.toContain("ainda não tem os valores");
  });
  it("campanha só pergunta B4 se as tarefas agendam", async () => {
    db.state.agenda = true;
    await save("B1", "campanha");
    await save("B2", { kind: "publico" });
    await save("B3", ["Atender quem veio da campanha"]);
    expect((await svc.nextQuestion(T, A))?.code).toBe("B5");
    await save("B3", ["Atender quem veio da campanha", "Marcar consultas"]);
    expect((await svc.nextQuestion(T, A))?.code).toBe("B4");
  });
  it("pulado sai da fila", async () => {
    await save("B1", "curriculos");
    await save("B2", { kind: "todos" });
    await save("B3", ["Receber currículos"]);
    await svc.saveAnswer(T, A, "B6", "pulado", { origin: "dono" });
    expect((await svc.nextQuestion(T, A))?.code).toBe("B7");
  });
});

describe("saveAnswer", () => {
  it("valida o formato por código", async () => {
    expect((await save("B1", "dentista")).ok).toBe(false);
    expect((await save("B3", [])).ok).toBe(false);
    expect((await save("B6", ["a", "b", "c", "d", "e", "f"])).ok).toBe(false);
    expect((await save("B7", { triggers: ["x"], extra: 1 })).ok).toBe(false);
    expect((await save("B9", {})).ok).toBe(false);
    expect((await save("B5", "grátis")).ok).toBe(false);
  });
  it("carimba estado e origem: dono confirma, IA deixa a confirmar", async () => {
    const owner = await save("B8", "sempre");
    expect(owner).toMatchObject({ ok: true });
    const brief = (owner as { brief: { agentHours: unknown; lastCode: string } }).brief;
    expect(brief.agentHours).toMatchObject({ value: "sempre", state: "confirmado", origin: "dono" });
    expect(brief.lastCode).toBe("B8");
    const ia = await save("B5", "valor", "ia");
    expect((ia as { brief: { pricePolicy: unknown } }).brief.pricePolicy).toMatchObject({ state: "a_confirmar", origin: "ia" });
  });
  it("nunca aceita agente de outra conta", async () => {
    const other = await svc.saveAnswer(T, "b1", "B8", "sempre", { origin: "dono" });
    expect(other).toMatchObject({ ok: false });
    expect(db.state.agents.b1.brief).toBeNull();
    expect(await svc.nextQuestion(T, "b1")).toBeNull();
    await expect(svc.getBrief(T, "b1")).rejects.toThrow();
    expect(db.state.wheres.every((w) => w.tenantId === T || w.id !== undefined)).toBe(true);
    expect(db.state.events).toEqual([]);
  });
  it("clínica sempre inclui urgência e pedido de pessoa na B7", async () => {
    const result = await save("B7", { triggers: ["Reclamação"], who: "Recepção" });
    const triggers = (result as { brief: { handoff: { value: { triggers: string[] } } } }).brief.handoff.value.triggers;
    expect(triggers).toEqual(expect.arrayContaining(["Reclamação", "Dor forte, sangramento ou trauma", "Pediu para falar com uma pessoa"]));
  });
  it("grava só código e hora no evento, nunca o texto", async () => {
    await save("B9", { know: "SEGREDO-DA-CLINICA-123", never: "falar de preço" });
    expect(db.state.events).toHaveLength(1);
    expect(Object.keys(db.state.events[0]).sort()).toEqual(["agentId", "code", "tenantId"]);
    expect(JSON.stringify(db.state.events)).not.toContain("SEGREDO");
  });
});

describe("activationBlockers", () => {
  const fill = async (role: string, who: string | null = "Recepção") => {
    await save("B1", role);
    await save("B2", { kind: "todos" });
    await save("B3", ["Tirar dúvidas"]);
    await save("B5", "valor");
    await save("B7", { triggers: ["Reclamação"], ...(who ? { who } : {}) });
    await save("B10", { name: "Ana" });
  };
  it("lista tudo no começo, em português", async () => {
    const blockers = await svc.activationBlockers(T, A);
    expect(blockers.join(" ")).toContain("o que o agente vai fazer");
    expect(blockers.some((b) => /nome/.test(b))).toBe(true);
  });
  it("clínica exige urgência e, em atender e agendar, a avaliação no Perfil", async () => {
    await fill("atender_agendar");
    let blockers = await svc.activationBlockers(T, A);
    expect(blockers.some((b) => b.includes("urgência"))).toBe(true);
    expect(blockers.some((b) => b.includes("avaliação"))).toBe(true);
    db.state.values = { urgency: "Avisar a equipe", evaluation: "Grátis" };
    blockers = await svc.activationBlockers(T, A);
    expect(blockers).toEqual([]);
  });
  it("urgência lida de material e ainda não confirmada continua bloqueando", async () => {
    await fill("retomar");
    db.state.values = { urgency: "x" };
    db.state.unconfirmed = ["urgency"];
    expect((await svc.activationBlockers(T, A)).some((b) => b.includes("urgência"))).toBe(true);
  });
  it("outros nichos não pedem urgência; imobiliária pede quem recebe os contatos", async () => {
    db.state.niche = "imobiliaria";
    await fill("qualificar", null);
    // sem "quem": a B7 foi gravada sem who
    const blockers = await svc.activationBlockers(T, A);
    expect(blockers.some((b) => b.includes("quem recebe os contatos"))).toBe(true);
    expect(blockers.some((b) => b.includes("urgência"))).toBe(false);
  });
  it("função sem B5 não exige regra de preço", async () => {
    db.state.niche = "outro";
    await save("B1", "confirmar_horarios");
    expect((await svc.activationBlockers(T, A)).some((b) => b.includes("preço"))).toBe(false);
  });
});

describe("closing", () => {
  it("só lista como 'faz' a tarefa ligada e configurada", async () => {
    db.state.niche = "outro";
    await save("B1", "atender_agendar");
    await save("B3", ["Tirar dúvidas", "Registrar o contato", "Marcar horários"]);
    let closing = await svc.closing(T, A);
    expect(closing.does).toContain("Tirar dúvidas");
    expect(closing.does).not.toContain("Registrar o contato");
    expect(closing.missing.some((m) => m.code === "B3" && m.label.includes("Registrar o contato"))).toBe(true);
    db.state.actions = [{ key: "register_lead", config: null }];
    closing = await svc.closing(T, A);
    expect(closing.does).toContain("Registrar o contato");
    expect(closing.doesNot).toContain("Não marca direto na agenda");
  });
  it("item pulado vai para 'falta configurar'", async () => {
    await save("B1", "curriculos");
    await svc.saveAnswer(T, A, "B6", "pulado", { origin: "dono" });
    const closing = await svc.closing(T, A);
    expect(closing.missing.some((m) => m.code === "B6")).toBe(true);
  });
});

describe("copyBriefFrom", () => {
  it("leva função, tarefas, limites e tom; não leva nome, público nem número", async () => {
    await save("B1", "atender_agendar");
    await save("B2", { kind: "outro_numero", text: "Número da filial", routingRule: "quando pedir currículo" });
    await save("B3", ["Tirar dúvidas"]);
    await save("B5", "valor");
    await save("B8", "sempre");
    await save("B10", { name: "Ana", tone: "proximo" });
    db.state.agents.a2 = { tenantId: T, brief: null, personaDraft: null, noShowConfig: null };
    const copied = await copyBriefFrom(T, A, "a2");
    expect(copied.ok).toBe(true);
    const brief = (copied as unknown as { brief: Record<string, { value: unknown; state: string } | undefined> }).brief;
    expect(brief.role?.value).toBe("atender_agendar");
    expect(brief.tasks?.value).toEqual(["Tirar dúvidas"]);
    expect(brief.agentHours?.value).toBe("sempre");
    expect(brief.tone?.value).toBe("proximo");
    expect(brief.audience).toMatchObject({ value: null, state: "vazio" });
    expect(brief.agentName).toBeUndefined();
    expect(brief.routingRule).toBeUndefined();
    expect((await svc.nextQuestion(T, "a2"))?.code).toBe("B2");
  });
  it("recusa agente de outra conta", async () => {
    expect(await copyBriefFrom(T, A, "b1")).toMatchObject({ ok: false });
    expect(await copyBriefFrom(T, "b1", A)).toMatchObject({ ok: false });
  });
});

describe("loadContext", () => {
  it("filtra ações e agente pela conta", async () => {
    await loadContext(T, A, "2026-01-01T00:00:00.000Z");
    expect(db.state.wheres).toEqual(expect.arrayContaining([{ id: A, tenantId: T }, expect.objectContaining({ tenantId: T, agentId: A })]));
  });
});
