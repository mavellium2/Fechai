import { beforeEach, describe, expect, it, vi } from "vitest";

/** A ficha vira a configuração do agente principal, sem ligar nada que envie mensagem. */
const db = vi.hoisted(() => {
  type Action = { key: string; enabled: boolean; config?: unknown };
  const state = {
    tenant: { name: "Clínica Exemplo", planKey: "FREE", onboardingCompleted: false, businessSegment: "odontologia" },
    profile: null as Record<string, unknown> | null,
    knowledge: [] as { question: string; answer: string }[],
    status: "coletando",
    clinicorp: false,
    agent: {} as Record<string, unknown>,
    actions: new Map<string, Action>(),
    wheres: [] as Record<string, unknown>[],
  };
  const scoped = <T>(args: { where: Record<string, unknown> }, value: T) => {
    state.wheres.push(args.where);
    return value;
  };
  const prisma = {
    tenant: {
      findUnique: async () => state.tenant,
      updateMany: async () => ({ count: state.tenant.onboardingCompleted ? 0 : 1 }),
    },
    agentProfile: { findUnique: async (args: { where: Record<string, unknown> }) => scoped(args, state.profile) },
    // Como no banco: da mais nova para a mais antiga.
    knowledgeItem: { findMany: async (args: { where: Record<string, unknown> }) => scoped(args, [...state.knowledge].reverse()) },
    onboardingSession: {
      findUnique: async (args: { where: Record<string, unknown> }) => scoped(args, { status: state.status }),
      updateMany: async (args: { where: { status: string }; data: { status: string } }) => {
        if (state.status === args.where.status) state.status = args.data.status;
        return scoped(args, { count: 1 });
      },
    },
    clinicorpIntegration: { findUnique: async (args: { where: Record<string, unknown> }) => scoped(args, state.clinicorp ? { tenantId: "t1" } : null) },
    agent: {
      findFirst: async (args: { where: Record<string, unknown> }) => scoped(args, { id: "a1" }),
      update: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        Object.assign(state.agent, args.data);
        return scoped(args, state.agent);
      },
    },
    tenantAction: {
      findMany: async (args: { where: Record<string, unknown> }) => scoped(args, [...state.actions.values()]),
      upsert: async (args: { where: { agentId_key: { key: string } }; create: Action; update: Partial<Action> }) => {
        const key = args.where.agentId_key.key;
        const old = state.actions.get(key);
        state.actions.set(key, old ? { ...old, ...args.update } : args.create);
        return scoped(args, {});
      },
    },
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
  };
  return { state, prisma };
});

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));

import { summarize } from "@/modules/onboarding-chat/agent-config";
import { applyProfileToAgent, getAgentSummary } from "@/modules/onboarding-chat/apply";

const day = { open: "08:00", close: "18:00" };

const profile = (niche: Record<string, unknown> = {}, columns: Record<string, unknown> = {}) => ({
  agentName: "Lia",
  tone: "proximo",
  canQuotePrice: "sim",
  goal: "agendar",
  address: "Rua Exemplo, 10",
  businessHours: { seg: day, sab: { open: "09:00", close: "12:00" } },
  services: [{ name: "Limpeza", priceCents: 15000 }],
  handoffRules: ["reclamacao", "pedido_humano"],
  nicheFields: {
    tasks: ["tirar_duvidas", "agendar", "confirmar_consulta", "recuperar_orcamento", "qualificar"],
    separations: ["nenhuma"],
    attendance: "misto",
    insurances: ["Convênio Fictício"],
    treatments: ["implante"],
    evaluation: "paga",
    evaluationPriceCents: 9900,
    urgency: "encaixe",
    ...niche,
  },
  unconfirmed: [] as string[],
  manual: [] as string[],
  imported: [] as string[],
  ...columns,
});

const prompt = () => String(db.state.agent.systemPrompt);
const action = (key: string) => db.state.actions.get(key)!;

beforeEach(() => {
  db.state.tenant = { name: "Clínica Exemplo", planKey: "FREE", onboardingCompleted: false, businessSegment: "odontologia" };
  db.state.profile = profile();
  db.state.knowledge = [];
  db.state.status = "coletando";
  db.state.clinicorp = false;
  db.state.agent = {};
  db.state.actions = new Map();
  db.state.wheres = [];
});

describe("aplicar a ficha no agente", () => {
  it("grava persona, informações e regras, com o agente desligado e a conversa no teste", async () => {
    expect(await applyProfileToAgent("t1")).toEqual({ ok: true, agentId: "a1" });
    expect(db.state.agent).toMatchObject({ name: "Lia", enabled: false, objective: "Agendar um horário" });
    for (const text of ["Rua Exemplo, 10", "Limpeza (R$", "150,00", "Convênio Fictício", "99,00", "nunca dá diagnóstico", "reclamação"]) {
      expect(prompt()).toContain(text);
    }
    expect(db.state.status).toBe("testando");
    expect(db.state.tenant.onboardingCompleted).toBe(false);
    expect(db.state.wheres.every((where) => where.tenantId === "t1")).toBe(true);
  });

  it("monta a grade da agenda e não liga nada que envie mensagem", async () => {
    db.state.actions.set("schedule_meeting", { key: "schedule_meeting", enabled: true, config: { reminderEnabled: true, durationMinutes: 30 } });
    db.state.tenant.planKey = "BUSINESS";
    await applyProfileToAgent("t1");
    const config = action("schedule_meeting").config as { weeklyAvailability: unknown[]; reminderEnabled: boolean; durationMinutes: number };
    expect(config.weeklyAvailability).toEqual([[], [{ start: 480, end: 1080 }], [], [], [], [], [{ start: 540, end: 720 }]]);
    expect(config).toMatchObject({ reminderEnabled: false, clinicorpQrEnabled: false, durationMinutes: 30, workdays: [1, 6] });
    expect(action("follow_up").enabled).toBe(false);
  });

  it("urgência que passa para a equipe entra nos motivos de transferência, mesmo sem marcar urgência", async () => {
    db.state.profile = profile({ urgency: "equipe" }, { handoffRules: ["reclamacao"] });
    await applyProfileToAgent("t1");
    expect(action("handoff_human")).toMatchObject({ enabled: true, config: { groupReason: "reclamação, urgência" } });
    expect(prompt()).toContain("quem decide é a equipe");
  });

  it("respostas escritas pelo cliente chegam às instruções do agente", async () => {
    db.state.profile = profile(
      { urgency: "A dentista liga para o paciente", evaluation: "Paga, mas abate no tratamento" },
      { canQuotePrice: "Só o valor da limpeza", goal: "Levar a pessoa até a recepção" },
    );
    await applyProfileToAgent("t1");
    for (const text of ["A dentista liga para o paciente", "Paga, mas abate no tratamento", "a regra da clínica é: “Só o valor da limpeza”"]) {
      expect(prompt()).toContain(text);
    }
    expect(db.state.agent).toMatchObject({ objective: "Levar a pessoa até a recepção" });
  });

  it("transferência recebe o motivo, sem grupo inventado", async () => {
    await applyProfileToAgent("t1");
    expect(action("handoff_human")).toMatchObject({
      enabled: true,
      config: { notifyGroup: false, groupId: null, groupReason: "reclamação, pedido de falar com alguém" },
    });
  });

  it("respeita o limite do plano, com agendar e transferir primeiro", async () => {
    await applyProfileToAgent("t1");
    expect([...db.state.actions.values()].filter((a) => a.enabled).map((a) => a.key).sort()).toEqual(["handoff_human", "schedule_meeting"]);
    const summary = (await getAgentSummary("t1"))!;
    expect(summary.leftOut.map((item) => item.label)).toEqual(
      expect.arrayContaining(["Triagem de contatos", "Confirmar consultas e reduzir faltas", "Retomar quem sumiu depois do orçamento"]),
    );
  });

  it("sem permissão de preço, nenhum valor entra nas instruções", async () => {
    db.state.profile = profile({}, { canQuotePrice: "nao" });
    await applyProfileToAgent("t1");
    expect(prompt()).not.toContain("R$");
    expect(prompt()).toContain("Nunca informe preços");
  });

  it("o que não foi confirmado não chega ao agente", async () => {
    db.state.profile = profile({ dentists: ["Dra. Fictícia"] }, { unconfirmed: ["dentists"] });
    await applyProfileToAgent("t1");
    expect(prompt()).not.toContain("Dra. Fictícia");
  });

  it("é idempotente e a correção mais nova vence", async () => {
    db.state.knowledge = [{ question: "Tem estacionamento?", answer: "Não temos." }];
    await applyProfileToAgent("t1");
    const first = prompt();
    await applyProfileToAgent("t1");
    expect(prompt()).toBe(first);

    db.state.knowledge.push({ question: "tem estacionamento?", answer: "Sim, na porta." });
    expect((await applyProfileToAgent("t1")).ok).toBe(true);
    expect(prompt()).toContain("Sim, na porta.");
    expect(prompt()).not.toContain("Não temos.");
  });

  it("reaplicar não volta quem já está conectando", async () => {
    db.state.status = "conectando";
    await applyProfileToAgent("t1");
    expect(db.state.status).toBe("conectando");
  });

  it("nunca sobrescreve agente de conta que concluiu o onboarding", async () => {
    db.state.tenant.onboardingCompleted = true;
    expect((await applyProfileToAgent("t1")).ok).toBe(false);
    expect(db.state.agent).toEqual({});
    expect(db.state.actions.size).toBe(0);
  });

  it("recusa ficha incompleta", async () => {
    db.state.profile = profile({}, { address: null });
    expect(await applyProfileToAgent("t1")).toEqual({ ok: false, error: "Falta preencher ou confirmar: Endereço." });
    expect(db.state.agent).toEqual({});
  });
});

describe("resumo", () => {
  it("avisa que o agendamento vai para o Clinicorp conectado", async () => {
    const warns = async () => (await getAgentSummary("t1"))!.notices.some((notice) => notice.includes("Clinicorp"));
    expect(await warns()).toBe(false);
    db.state.clinicorp = true;
    expect(await warns()).toBe(true);
  });

  it("sem agendamento ligado, não fala em Clinicorp", () => {
    const summary = summarize({ niche: "odontologia", values: { tasks: ["tirar_duvidas"] }, unconfirmed: [], missing: [], knowledgeCount: 0, actionLimit: 2, clinicorp: true });
    expect(summary.notices.join(" ")).not.toContain("Clinicorp");
  });
});
