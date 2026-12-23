import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ message: { findFirst: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { contactSpokeAgain, isStaleIncoming, STALE_INCOMING_MS } from "@/modules/agent-engine/turn-guards";

describe("mensagens seguidas e mensagem antiga", () => {
  beforeEach(() => db.message.findFirst.mockReset());

  it("responde a última: só a mensagem mais nova segue", async () => {
    db.message.findFirst.mockResolvedValueOnce({ createdAt: new Date() }).mockResolvedValueOnce({ id: "m2" });
    expect(await contactSpokeAgain("t1", "c1", "m1")).toBe(true);
  });

  it("sem mensagem nova, o turno responde", async () => {
    db.message.findFirst.mockResolvedValueOnce({ createdAt: new Date() }).mockResolvedValueOnce(null);
    expect(await contactSpokeAgain("t1", "c1", "m1")).toBe(false);
  });

  it("mensagens no mesmo instante: o desempate é pelo id", async () => {
    const at = new Date();
    db.message.findFirst.mockResolvedValueOnce({ createdAt: at }).mockResolvedValueOnce(null);
    await contactSpokeAgain("t1", "c1", "m1");
    expect(db.message.findFirst.mock.calls[1][0].where.OR).toEqual([{ createdAt: { gt: at } }, { createdAt: at, id: { gt: "m1" } }]);
  });

  it("filtra pela conta", async () => {
    db.message.findFirst.mockResolvedValue(null);
    await contactSpokeAgain("t1", "c1", "m1");
    expect(db.message.findFirst.mock.calls[0][0].where.conversation).toEqual({ tenantId: "t1" });
  });

  it("mensagem antiga não ganha resposta automática", () => {
    const now = Date.now();
    expect(isStaleIncoming(new Date(now - STALE_INCOMING_MS - 1), now)).toBe(true);
    expect(isStaleIncoming(new Date(now - 60_000), now)).toBe(false);
    expect(isStaleIncoming(undefined, now)).toBe(false);
  });
});
