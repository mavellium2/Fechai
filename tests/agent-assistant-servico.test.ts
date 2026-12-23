import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const db = vi.hoisted(() => ({ changes: [] as Row[], requests: [] as Row[], agents: [{ id: "ag1", tenantId: "t1" }] as Row[], seq: 0 }));
const cap = vi.hoisted(() => ({ state: { value: 1 } as Row, write: vi.fn(), sends: false, overwrite: null as string | null, scope: undefined as string | undefined, impact: vi.fn() }));
const audit = vi.hoisted(() => vi.fn());
const calls = vi.hoisted(() => ({ wheres: [] as Row[] }));

const match = (row: Row, where: Row) =>
  Object.entries(where).every(([k, v]) => (v && typeof v === "object" && "lte" in v ? row[k] <= v.lte : row[k] === v));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    agent: { findFirst: async ({ where }: Row) => db.agents.find((a) => match(a, where)) ?? null },
    assistantChange: {
      create: async ({ data }: Row) => {
        const row = { id: `c${++db.seq}`, createdAt: new Date(), appliedAt: null, undoneAt: null, ...data };
        db.changes.push(row);
        return row;
      },
      findFirst: async ({ where }: Row) => (calls.wheres.push(where), db.changes.find((r) => match(r, where)) ?? null),
      findMany: async ({ where }: Row) => (calls.wheres.push(where), db.changes.filter((r) => match(r, where))),
      updateMany: async ({ where, data }: Row) => {
        calls.wheres.push(where);
        const rows = db.changes.filter((r) => match(r, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    assistantRequest: { create: async ({ data }: Row) => (db.requests.push(data), data) },
  },
}));
vi.mock("@/modules/audit/log", () => ({ recordAudit: audit }));
vi.mock("@/modules/agent-assistant/catalog", () => ({
  getCapability: (key: string) =>
    key === "follow_up"
      ? {
          key: "follow_up",
          schema: z.object({ value: z.number() }),
          screen: (id: string) => `/agentes/${id}`,
          requires: async () => null,
          read: async () => ({ ...cap.state }),
          preview: (_c: unknown, p: { value: number }) => ({ value: p.value }),
          write: async (_a: unknown, s: Row) => {
            cap.write(s);
            cap.state = { ...s };
          },
          summarize: (b: Row, a: Row) => `de ${b.value} para ${a.value}`,
          sendsToContacts: () => cap.sends,
          overwritesHandEdit: () => cap.overwrite,
          scope: cap.scope,
          impact: cap.impact,
        }
      : undefined,
}));

import { applyChange, getChange, listChanges, proposeChange, recordUnmetRequest, rejectChange, undoChange } from "@/modules/agent-assistant/service";

const actor = { tenantId: "t1", userId: "u1", agentId: "ag1" };

beforeEach(() => {
  db.changes = [];
  db.requests = [];
  db.seq = 0;
  calls.wheres = [];
  cap.state = { value: 1 };
  cap.sends = false;
  cap.overwrite = null;
  cap.scope = undefined;
  cap.impact.mockReset();
  cap.write.mockClear();
  audit.mockClear();
});

async function propose(value = 2) {
  const r = await proposeChange(actor, "follow_up", { value });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

describe("assistente: serviço", () => {
  it("função da conta carrega scope e os agentes afetados, com o tenantId da conta", async () => {
    cap.scope = "account";
    cap.impact.mockResolvedValue([{ id: "ag1", name: "Aurora" }, { id: "ag2", name: "Bia" }]);
    const view = await propose();
    expect(view.scope).toBe("account");
    expect(view.affectedAgents).toEqual(["Aurora", "Bia"]);
    expect(cap.impact).toHaveBeenCalledWith("t1", { value: 1 }, { value: 2 });
  });

  it("função do agente não consulta impacto", async () => {
    const view = await propose();
    expect(view.scope).toBe("agent");
    expect(view.affectedAgents).toEqual([]);
    expect(cap.impact).not.toHaveBeenCalled();
  });

  it("propor grava pendente sem tocar o agente", async () => {
    const v = await propose();
    expect(v.status).toBe("pending");
    expect(v.summary).toBe("de 1 para 2");
    expect(cap.write).not.toHaveBeenCalled();
    expect(cap.state).toEqual({ value: 1 });
    expect(db.changes[0].expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 60 * 1000);
  });

  it("recusa parâmetro inválido, função desconhecida e mudança nula", async () => {
    expect((await proposeChange(actor, "follow_up", { value: "x" })).ok).toBe(false);
    expect((await proposeChange(actor, "audio", {})).ok).toBe(false);
    expect((await proposeChange(actor, "follow_up", { value: 1 })).ok).toBe(false);
    expect(db.changes).toHaveLength(0);
  });

  it("aplica e audita", async () => {
    const v = await propose();
    const r = await applyChange(actor, v.id);
    expect(r.ok && r.value.status).toBe("applied");
    expect(cap.write).toHaveBeenCalledWith({ value: 2 });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.assistant_applied", tenantId: "t1" }));
  });

  it("fica desatualizada se o estado mudou depois da proposta", async () => {
    const v = await propose();
    cap.state = { value: 9 };
    const r = await applyChange(actor, v.id);
    expect(r.ok).toBe(false);
    expect(db.changes[0].status).toBe("stale");
    expect(cap.write).not.toHaveBeenCalled();
  });

  it("não aplica proposta expirada", async () => {
    const v = await propose();
    db.changes[0].expiresAt = new Date(Date.now() - 1000);
    expect((await applyChange(actor, v.id)).ok).toBe(false);
    expect(db.changes[0].status).toBe("expired");
    expect(cap.write).not.toHaveBeenCalled();
  });

  it("exige confirmação quando liga envio ao contato", async () => {
    cap.sends = true;
    const v = await propose();
    expect(v.needsConfirmation).toBe(true);
    expect((await applyChange(actor, v.id)).ok).toBe(false);
    expect(cap.write).not.toHaveBeenCalled();
    expect((await applyChange(actor, v.id, { confirmed: true })).ok).toBe(true);
  });

  it("prompt editado à mão: só aplica com confirmação e o cartão traz o aviso", async () => {
    cap.overwrite = "Entendo que o prompt será refeito.";
    const v = await propose();
    expect(v.needsConfirmation).toBe(true);
    expect(v.confirmationText).toBe("Entendo que o prompt será refeito.");
    expect((await applyChange(actor, v.id)).ok).toBe(false);
    expect(cap.write).not.toHaveBeenCalled();
    expect((await applyChange(actor, v.id, { confirmed: true })).ok).toBe(true);
    expect(cap.write).toHaveBeenCalledTimes(1);
  });

  it("duplo clique grava uma vez", async () => {
    const v = await propose();
    const [a, b] = await Promise.all([applyChange(actor, v.id), applyChange(actor, v.id)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(cap.write).toHaveBeenCalledTimes(1);
  });

  it("desfaz restaurando o antes", async () => {
    const v = await propose();
    await applyChange(actor, v.id);
    const r = await undoChange(actor, v.id);
    expect(r.ok && r.value.status).toBe("undone");
    expect(cap.state).toEqual({ value: 1 });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.assistant_undone" }));
  });

  it("recusa desfazer se alguém editou depois", async () => {
    const v = await propose();
    await applyChange(actor, v.id);
    cap.state = { value: 7 };
    cap.write.mockClear();
    const r = await undoChange(actor, v.id);
    expect(!r.ok && r.error).toMatch(/editou/);
    expect(cap.write).not.toHaveBeenCalled();
    expect(db.changes[0].status).toBe("applied");
  });

  it("só desfaz aplicada e só recusa pendente", async () => {
    const v = await propose();
    expect((await undoChange(actor, v.id)).ok).toBe(false);
    expect((await rejectChange(actor, v.id)).ok).toBe(true);
    expect(db.changes[0].status).toBe("rejected");
    expect((await applyChange(actor, v.id)).ok).toBe(false);
  });

  it("isola por conta e por agente", async () => {
    const v = await propose();
    const other = { tenantId: "t2", userId: "u2", agentId: "ag1" };
    expect(await getChange(other, v.id)).toBeNull();
    expect((await applyChange(other, v.id)).ok).toBe(false);
    expect(await listChanges(other)).toHaveLength(0);
    expect((await proposeChange(other, "follow_up", { value: 3 })).ok).toBe(false);
    expect(await getChange({ ...actor, agentId: "ag2" }, v.id)).toBeNull();
    expect(calls.wheres.every((w) => w.tenantId && w.agentId)).toBe(true);
    expect(cap.write).not.toHaveBeenCalled();
  });

  it("lista marcando expiradas", async () => {
    await propose();
    db.changes[0].expiresAt = new Date(Date.now() - 1000);
    const list = await listChanges(actor);
    expect(list[0].status).toBe("expired");
  });

  it("registra pedido não atendido cortando em 500 caracteres", async () => {
    await recordUnmetRequest(actor, "a".repeat(800));
    expect(db.requests[0].text).toHaveLength(500);
    expect(db.requests[0]).toMatchObject({ tenantId: "t1", agentId: "ag1" });
    await recordUnmetRequest({ ...actor, tenantId: "t2" }, "x");
    expect(db.requests).toHaveLength(1);
  });
});
