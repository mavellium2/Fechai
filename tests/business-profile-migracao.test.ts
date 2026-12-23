import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const state = {
    row: null as Record<string, unknown> | null,
    actions: [] as { key: string; config: unknown }[],
    agent: { id: "a1" } as { id: string } | null,
    wheres: [] as Record<string, unknown>[],
  };
  const prisma = {
    tenant: { findUnique: async () => ({ businessSegment: "odontologia" }) },
    agent: { findFirst: async (a: { where: Record<string, unknown> }) => (state.wheres.push(a.where), state.agent) },
    tenantAction: { findMany: async (a: { where: Record<string, unknown> }) => (state.wheres.push(a.where), state.actions) },
    agentProfile: { findUnique: async () => state.row },
  };
  return { state, prisma, setProfileField: vi.fn() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/modules/agent-profile/service", async (original) => ({
  ...(await original<typeof import("@/modules/agent-profile/service")>()),
  setProfileField: db.setProfileField,
}));

import { hoursFromSchedule, migrateAgentFactsToProfile } from "@/modules/business-profile/migrate";

beforeEach(() => {
  db.state.row = null;
  db.state.agent = { id: "a1" };
  db.state.wheres = [];
  db.state.actions = [
    { key: "business_info", config: { address: "Rua A, 1", services: [{ name: "Limpeza", priceCents: 10000 }], payment: ["pix"], insurances: [] } },
    { key: "schedule_meeting", config: { workdays: [1, 2], startTime: "09:00", endTime: "17:00" } },
  ];
  db.setProfileField.mockReset().mockResolvedValue({ ok: true });
});

describe("migrateAgentFactsToProfile", () => {
  it("dry-run conta e não grava", async () => {
    const r = await migrateAgentFactsToProfile("t1", { dryRun: true });
    expect(r.filled.sort()).toEqual(["address", "businessHours", "payment", "services"]);
    expect(r.applied).toBe(false);
    expect(db.setProfileField).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toContain("Rua A");
  });

  it("aplica com origem migracao", async () => {
    const r = await migrateAgentFactsToProfile("t1", { dryRun: false });
    expect(r.applied).toBe(true);
    expect(db.setProfileField).toHaveBeenCalledTimes(4);
    expect(db.setProfileField.mock.calls.every(([t, i]) => t === "t1" && i.origin === "form" && i.confirmed)).toBe(true);
  });

  it("não sobrescreve campo já preenchido e confirmado", async () => {
    db.state.row = { address: "Outro endereço", unconfirmed: [] };
    const r = await migrateAgentFactsToProfile("t1", { dryRun: false });
    expect(r.kept).toEqual(["address"]);
    expect(db.setProfileField.mock.calls.map(([, i]) => i.field)).not.toContain("address");
  });

  it("preenche campo que ainda está a confirmar", async () => {
    db.state.row = { address: "Rascunho", unconfirmed: ["address"] };
    const r = await migrateAgentFactsToProfile("t1", { dryRun: true });
    expect(r.filled).toContain("address");
  });

  it("escopa por tenantId e tolera conta sem agente", async () => {
    await migrateAgentFactsToProfile("t1", { dryRun: true });
    expect(db.state.wheres.every((w) => w.tenantId === "t1")).toBe(true);
    db.state.agent = null;
    expect((await migrateAgentFactsToProfile("t1")).filled).toEqual([]);
  });

  it("converte o expediente em horário da empresa", () => {
    expect(hoursFromSchedule({ workdays: [1, 6], startTime: "08:00", endTime: "12:00" })).toEqual({
      seg: { open: "08:00", close: "12:00" },
      sab: { open: "08:00", close: "12:00" },
    });
  });
});
