import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const db = vi.hoisted(() => ({ conversations: [] as Row[], messages: [] as Row[], seq: 0 }));
const match = (row: Row, where: Row) => Object.entries(where).every(([k, v]) => row[k] === v);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    assistantConversation: {
      count: async ({ where }: Row) => db.conversations.filter((r) => match(r, where)).length,
      create: async ({ data }: Row) => { const row = { id: `c${++db.seq}`, title: "", updatedAt: new Date(), ...data }; db.conversations.push(row); return row; },
      findMany: async ({ where }: Row) => db.conversations.filter((r) => match(r, where)),
      findFirst: async ({ where }: Row) => db.conversations.find((r) => match(r, where)) ?? null,
      deleteMany: async ({ where }: Row) => { const keep = db.conversations.filter((r) => !match(r, where)); const count = db.conversations.length - keep.length; db.conversations = keep; return { count }; },
      updateMany: async ({ where, data }: Row) => { const rows = db.conversations.filter((r) => match(r, where)); rows.forEach((r) => Object.assign(r, data)); return { count: rows.length }; },
    },
    assistantMessage: {
      findFirst: async ({ where }: Row) => db.messages.find((r) => match(r, where)) ?? null,
      findMany: async ({ where }: Row) => db.messages.filter((r) => match(r, where)),
      updateMany: async ({ where, data }: Row) => { const rows = db.messages.filter((r) => match(r, where)); rows.forEach((r) => Object.assign(r, data)); return { count: rows.length }; },
      create: async ({ data }: Row) => { const row = { id: `m${++db.seq}`, createdAt: new Date(), ...data }; db.messages.push(row); return row; },
    },
  },
}));

import { LEGACY_TITLE, createConversation, deleteConversation, listConversations, ownsConversation } from "@/modules/agent-assistant/chat/conversations";
import { prismaHistory, titleFrom } from "@/modules/agent-assistant/chat/history";

const actor = { tenantId: "t1", userId: "u1", agentId: "a1" };

beforeEach(() => { db.conversations = []; db.messages = []; db.seq = 0; });

describe("várias conversas no Ajustar conversando", () => {
  it("mensagens antigas, sem conversa, viram uma 'Conversa anterior' uma só vez", async () => {
    db.messages.push({ id: "old", tenantId: "t1", agentId: "a1", conversationId: null, role: "user", content: "oi" });
    const first = await listConversations(actor);
    expect(first.map((c) => c.title)).toEqual([LEGACY_TITLE]);
    expect(db.messages[0].conversationId).toBe(first[0].id);
    expect(await listConversations(actor)).toHaveLength(1);
  });

  it("cada conversa tem as suas mensagens", async () => {
    const a = await createConversation(actor);
    const b = await createConversation(actor);
    await prismaHistory.save({ ...actor, conversationId: a.id }, "user", "fala mais informal");
    await prismaHistory.save({ ...actor, conversationId: b.id }, "user", "só cobra em horário comercial");
    expect((await prismaHistory.load({ ...actor, conversationId: a.id })).map((m) => m.content)).toEqual(["fala mais informal"]);
    expect((await prismaHistory.load({ ...actor, conversationId: b.id })).map((m) => m.content)).toEqual(["só cobra em horário comercial"]);
  });

  it("a primeira fala do cliente dá o título e as seguintes não trocam", async () => {
    const c = await createConversation(actor);
    const ctx = { ...actor, conversationId: c.id };
    await prismaHistory.save(ctx, "user", "Fala mais informal");
    await prismaHistory.save(ctx, "assistant", "Certo");
    await prismaHistory.save(ctx, "user", "Outra coisa");
    expect(db.conversations[0].title).toBe("Fala mais informal");
  });

  it("título longo é cortado em uma linha", () => {
    expect(titleFrom("a\n\nb  c")).toBe("a b c");
    expect(titleFrom("x".repeat(100))).toHaveLength(60);
  });

  it("não enxerga nem apaga conversa de outra conta ou de outro agente", async () => {
    const mine = await createConversation(actor);
    expect(await ownsConversation({ ...actor, tenantId: "t2" }, mine.id)).toBe(false);
    expect(await ownsConversation({ ...actor, agentId: "a2" }, mine.id)).toBe(false);
    expect(await deleteConversation({ ...actor, tenantId: "t2" }, mine.id)).toBe(false);
    expect(await listConversations({ ...actor, tenantId: "t2" })).toEqual([]);
    expect(await deleteConversation(actor, mine.id)).toBe(true);
  });

  it("sem conversa (criar agente) o histórico segue único por agente", async () => {
    await prismaHistory.save(actor, "assistant", "Oi!");
    expect(await prismaHistory.load(actor)).toHaveLength(1);
  });
});
