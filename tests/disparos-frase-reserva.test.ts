import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ create: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(), campaign: vi.fn(), log: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    reportEvent: { create: mocks.create, deleteMany: mocks.deleteMany, findMany: mocks.findMany },
    broadcastCampaign: { findFirst: mocks.campaign },
  },
}));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: mocks.log }));

import {
  activeHolidaySeason, claimHolidayGreeting, hasHolidayGreeting, holidayGreetingKey, releaseHolidayGreeting,
} from "@/modules/broadcasts/holiday-claims";
import { findHoliday, holidayCampaignPrefix } from "@/modules/broadcasts/holidays";

const input = { tenantId: "t1", conversationId: "c1", leadId: "l1", holidayKey: "ano-novo", year: 2027, via: "agent" as const };
const key = "holiday:t1:ano-novo:2027:l1";

beforeEach(() => vi.clearAllMocks());

describe("reserva da frase", () => {
  it("chave", () => expect(holidayGreetingKey("t1", "ano-novo", 2027, "l1")).toBe(key));

  it("primeira reserva vale e grava tenantId, kind e chave", async () => {
    mocks.create.mockResolvedValue({});
    expect(await claimHolidayGreeting(input)).toBe(true);
    expect(mocks.create).toHaveBeenCalledWith({ data: { tenantId: "t1", conversationId: "c1", kind: "holiday_greeting", dedupKey: key } });
  });
  it("segunda reserva (P2002) devolve false sem log", async () => {
    mocks.create.mockRejectedValue({ code: "P2002" });
    expect(await claimHolidayGreeting(input)).toBe(false);
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it("erro do banco devolve false, registra e não lança", async () => {
    mocks.create.mockRejectedValue(new Error("db fora"));
    await expect(claimHolidayGreeting(input)).resolves.toBe(false);
    expect(mocks.log).toHaveBeenCalledOnce();
  });
  it("release apaga por chave e tenantId", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 1 });
    await releaseHolidayGreeting(input);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { tenantId: "t1", dedupKey: key } });
  });
  it("release não lança", async () => {
    mocks.deleteMany.mockRejectedValue(new Error("x"));
    await expect(releaseHolidayGreeting(input)).resolves.toBeUndefined();
  });
  it("hasHolidayGreeting filtra por tenant e devolve os leads com reserva", async () => {
    mocks.findMany.mockResolvedValue([{ dedupKey: "holiday:t1:ano-novo:2027:l2" }]);
    const set = await hasHolidayGreeting("t1", "ano-novo", 2027, ["l1", "l2"]);
    expect([...set]).toEqual(["l2"]);
    expect(mocks.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", kind: "holiday_greeting" });
  });
  it("hasHolidayGreeting sem leads não consulta", async () => {
    expect((await hasHolidayGreeting("t1", "ano-novo", 2027, [])).size).toBe(0);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});

describe("activeHolidaySeason", () => {
  const holiday = findHoliday("ano-novo")!;
  const endsAt = new Date("2026-12-31T19:00:00Z");
  it("sem campanha => null", async () => {
    mocks.campaign.mockResolvedValue(null);
    expect(await activeHolidaySeason("t1", new Date("2026-12-29T12:00:00Z"))).toBeNull();
  });
  it("campanha ativa na temporada, filtrando por tenant, prefixo e não cancelada", async () => {
    mocks.campaign.mockResolvedValue({ scheduledAt: endsAt });
    const r = await activeHolidaySeason("t1", new Date("2026-12-29T12:00:00Z"));
    expect(r).toEqual({ holiday, year: 2027, endsAt });
    expect(mocks.campaign.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1", status: { not: "cancelled" }, id: { startsWith: holidayCampaignPrefix("t1", holiday, 2027) },
    });
  });
  it("fora da temporada => null", async () => {
    mocks.campaign.mockResolvedValue({ scheduledAt: endsAt });
    expect(await activeHolidaySeason("t1", new Date("2026-12-24T12:00:00Z"))).toBeNull();
    expect(await activeHolidaySeason("t1", new Date("2026-12-31T20:00:00Z"))).toBeNull();
  });
});
