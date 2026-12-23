import { beforeEach, describe, expect, it, vi } from "vitest";

/** O fim do onboarding: descoberta completa conclui a conta e abre o primeiro agente, sem tocar no agente. */
const db = vi.hoisted(() => {
  const state = {
    tenant: { onboardingCompleted: false, businessSegment: "outro" as string | null },
    profile: null as Record<string, unknown> | null,
    session: null as { status: string; completedAt: Date | null } | null,
    agentWrites: 0,
    wheres: [] as Record<string, unknown>[],
  };
  const prisma = {
    tenant: {
      findUnique: async () => state.tenant,
      updateMany: async (args: { where: Record<string, unknown>; data: { onboardingCompleted: boolean } }) => {
        state.wheres.push(args.where);
        if (state.tenant.onboardingCompleted !== args.where.onboardingCompleted) return { count: 0 };
        state.tenant.onboardingCompleted = args.data.onboardingCompleted;
        return { count: 1 };
      },
    },
    agentProfile: { findUnique: async () => state.profile },
    onboardingSession: {
      findUnique: async () => state.session,
      updateMany: async (args: { where: Record<string, unknown>; data: { status?: string } }) => {
        state.wheres.push(args.where);
        if (!state.session || (args.where.status && state.session.status !== args.where.status)) return { count: 0 };
        if (args.data.status) state.session.status = args.data.status;
        return { count: 1 };
      },
    },
    agent: { update: async () => (state.agentWrites += 1), updateMany: async () => (state.agentWrites += 1) },
    tenantAction: { upsert: async () => (state.agentWrites += 1) },
    $transaction: async (run: (tx: unknown) => unknown) => run(prisma),
  };
  return { state, prisma };
});

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));

import { completeDiscovery } from "@/modules/onboarding-chat/finish";
import { systemPrompt } from "@/modules/onboarding-chat/prompt";
import { welcome } from "@/modules/onboarding-chat/session";

const complete = { nicheFields: { businessType: "Escola de idiomas", tasks: ["agendar"], separations: ["nenhuma"] }, unconfirmed: [] as string[], manual: [], imported: [] };

beforeEach(() => {
  db.state.tenant = { onboardingCompleted: false, businessSegment: "outro" };
  db.state.profile = { ...complete };
  db.state.session = { status: "coletando", completedAt: null };
  db.state.agentWrites = 0;
  db.state.wheres = [];
});

describe("fim da descoberta", () => {
  it("conclui o onboarding, leva a conversa ao primeiro agente e não grava no agente nem em completedAt", async () => {
    expect(await completeDiscovery("t1")).toEqual({ ok: true });
    expect(db.state.tenant.onboardingCompleted).toBe(true);
    expect(db.state.session).toEqual({ status: "testando", completedAt: null });
    expect(db.state.agentWrites).toBe(0);
  });

  it("só exige a descoberta: o resto da ficha pode estar vazio", async () => {
    expect((await completeDiscovery("t1")).ok).toBe(true);
  });

  it("recusa descoberta incompleta ou não confirmada", async () => {
    db.state.profile = { ...complete, nicheFields: { businessType: "Escola de idiomas", tasks: ["agendar"] } };
    expect(await completeDiscovery("t1")).toEqual({ ok: false, error: "Falta preencher ou confirmar: Atendimentos separados." });
    db.state.profile = { ...complete, unconfirmed: ["businessType"] };
    expect(await completeDiscovery("t1")).toEqual({ ok: false, error: "Falta preencher ou confirmar: O que a empresa faz." });
    expect(db.state.tenant.onboardingCompleted).toBe(false);
    expect(db.state.session!.status).toBe("coletando");
  });

  it("segunda aba não conclui de novo, e a conversa que já avançou é recusada", async () => {
    expect((await completeDiscovery("t1")).ok).toBe(true);
    expect((await completeDiscovery("t1")).ok).toBe(false);

    db.state.session!.status = "coletando";
    expect(await completeDiscovery("t1")).toMatchObject({ ok: false });
    expect(db.state.session!.status).toBe("coletando");
  });

  it("sem conversa, não conclui", async () => {
    db.state.session = null;
    expect(await completeDiscovery("t1")).toEqual({ ok: false, error: "Conversa não encontrada." });
  });
});

describe("conversa só de descoberta", () => {
  it("a boas-vindas fala em conhecer o negócio e no primeiro agente, sem prometer ensinar o atendimento", () => {
    for (const niche of ["odontologia", "imobiliaria", "outro"] as const) {
      const text = welcome("Ana Souza", undefined, niche);
      expect(text).toContain("conhecer o seu negócio");
      expect(text).toContain("primeiro agente");
      expect(text).not.toContain("ensina como ele deve atender");
    }
  });

  it("o prompt lista só campos de descoberta, mesmo com a ficha já tendo outros valores", () => {
    const prompt = systemPrompt({
      businessName: "Clínica Exemplo",
      userName: "Ana",
      pains: null,
      agentLimit: 1,
      profile: { niche: "odontologia", values: { address: "Rua A, 10", tasks: ["agendar"] }, unconfirmed: [], progress: 25 },
    });
    expect(prompt).toContain("- tasks (O que o agente vai fazer)");
    expect(prompt).not.toContain("address");
    expect(prompt).not.toContain("businessHours");
    expect(prompt).not.toContain("agentName");
    expect(prompt).toContain("separations");
  });
});
