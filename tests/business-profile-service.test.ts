import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const state = { row: null as Record<string, unknown> | null, wheres: [] as Record<string, unknown>[], agents: [] as unknown[] };
  const prisma = {
    tenant: { findUnique: async () => ({ businessSegment: "odontologia" }) },
    agentProfile: {
      findUnique: async (a: { where: Record<string, unknown> }) => (state.wheres.push(a.where), state.row),
    },
    agent: { findMany: async (a: { where: Record<string, unknown> }) => (state.wheres.push(a.where), state.agents) },
  };
  return { state, prisma, setProfileField: vi.fn() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/modules/agent-profile/service", async (original) => ({
  ...(await original<typeof import("@/modules/agent-profile/service")>()),
  setProfileField: db.setProfileField,
}));

import { agentsReadingProfile, getBusinessFacts, saveBusinessFacts } from "@/modules/business-profile/service";

beforeEach(() => {
  db.state.row = null;
  db.state.wheres = [];
  db.state.agents = [];
  db.setProfileField.mockReset().mockResolvedValue({ ok: true });
});

describe("getBusinessFacts", () => {
  it("sem linha devolve fatos vazios", async () => {
    expect(await getBusinessFacts("t1")).toEqual({ address: null, services: [], payment: [], insurances: [], businessHours: {} });
  });

  it("lê colunas e nicheFields e ignora valor inválido", async () => {
    db.state.row = {
      address: "Rua A, 10",
      services: [{ name: "Limpeza", priceCents: 15000 }],
      businessHours: { seg: { open: "18:00", close: "08:00" } },
      nicheFields: { payment: ["pix"], insurances: "lixo" },
    };
    const facts = await getBusinessFacts("t1");
    expect(facts.address).toBe("Rua A, 10");
    expect(facts.services).toEqual([{ name: "Limpeza", priceCents: 15000 }]);
    expect(facts.payment).toEqual(["pix"]);
    expect(facts.insurances).toEqual([]);
    expect(facts.businessHours).toEqual({});
  });

  it("filtra por tenantId", async () => {
    await getBusinessFacts("t1");
    expect(db.state.wheres).toContainEqual({ tenantId: "t1" });
  });
});

describe("saveBusinessFacts", () => {
  it("grava só os campos do patch", async () => {
    const r = await saveBusinessFacts("t1", { address: "Rua B" }, "assistente");
    expect(r).toEqual({ ok: true });
    expect(db.setProfileField).toHaveBeenCalledTimes(1);
    expect(db.setProfileField.mock.calls[0][1]).toMatchObject({ field: "address", value: "Rua B" });
  });

  it.each([
    ["dono", "form", true],
    ["assistente", "chat", true],
    ["material", "fonte", false],
    ["migracao", "form", true],
  ] as const)("origem %s vira %s (confirmado: %s)", async (origin, expected, confirmed) => {
    await saveBusinessFacts("t1", { payment: ["pix"] }, origin);
    expect(db.setProfileField.mock.calls[0][0]).toBe("t1");
    expect(db.setProfileField.mock.calls[0][1]).toMatchObject({ origin: expected, confirmed });
  });

  it("devolve ok:false com mensagem quando o campo está protegido", async () => {
    db.setProfileField.mockResolvedValue({ ok: false, error: 'O cliente editou "Endereço" à mão.' });
    const r = await saveBusinessFacts("t1", { address: "Rua C" }, "assistente");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("editou");
  });

  it("só o dono esvazia um campo", async () => {
    expect((await saveBusinessFacts("t1", { payment: [] }, "assistente")).ok).toBe(false);
    expect(db.setProfileField).not.toHaveBeenCalled();
    await saveBusinessFacts("t1", { payment: [] }, "dono");
    expect(db.setProfileField.mock.calls[0][1]).toMatchObject({ value: null });
  });
});

describe("agentsReadingProfile", () => {
  it("lista não arquivados da conta", async () => {
    db.state.agents = [{ id: "a1", name: "Ana" }];
    expect(await agentsReadingProfile("t1")).toEqual([{ id: "a1", name: "Ana" }]);
    expect(db.state.wheres).toContainEqual({ tenantId: "t1", archived: false });
  });
});
