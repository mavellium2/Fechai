import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  leads: vi.fn(), campaigns: vi.fn(), create: vi.fn(), recent: vi.fn(), blocked: vi.fn(),
  list: vi.fn(), createTemplate: vi.fn(), log: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findMany: mocks.leads },
    broadcastCampaign: { findMany: mocks.campaigns, create: mocks.create },
    $transaction: (all: Promise<unknown>[]) => Promise.all(all),
  },
}));
vi.mock("@/modules/whatsapp/blocklist", async () => ({
  canonicalPhone: (await import("@/modules/whatsapp/contact-phone")).canonicalPhone,
}));
vi.mock("@/modules/whatsapp/contact-suppression", () => ({ blockedCanonicalPhones: mocks.blocked }));
vi.mock("@/modules/broadcasts/recent", () => ({ recentlyContacted: mocks.recent }));
vi.mock("@/modules/broadcasts/template-log", () => ({ recordTemplateCreated: mocks.log }));

import type { BroadcastConnection } from "@/modules/broadcasts/connection";
import { scheduleHoliday } from "@/modules/broadcasts/holiday-greetings";
import { findHoliday, holidayCostCents, resolveHolidaySend } from "@/modules/broadcasts/holidays";
import { nextBroadcastTime } from "@/modules/broadcasts/schedule";

const ano = findHoliday("ano-novo")!;
const natal = findHoliday("natal")!;
const now = new Date("2026-12-24T13:00:00Z");
const input = (extra: { sendDay?: number; sendTime?: string } = {}, holiday = ano) => ({
  tenantId: "t1", userId: "u1", label: "dono", holiday, signature: "Clínica", phones: ["5511987654321"], now, ...extra,
  tenantConnection: {
    phoneNumberId: "p1", displayPhone: null,
    provider: { listManagedTemplates: mocks.list, createMessageTemplate: mocks.createTemplate },
  } as unknown as BroadcastConnection,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.leads.mockResolvedValue([{ phone: "5511987654321", name: "Ana", conversation: { followUpReason: null } }]);
  mocks.campaigns.mockResolvedValue([]);
  mocks.create.mockResolvedValue({});
  mocks.recent.mockResolvedValue([]);
  mocks.blocked.mockResolvedValue(new Set());
  mocks.list.mockResolvedValue([]);
  mocks.createTemplate.mockResolvedValue({ id: "m1", status: "PENDING", category: "MARKETING" });
});

describe("horário do Ano Novo", () => {
  it("o padrão é 31/12 às 16h, com faixa até 18h", () => {
    const r = resolveHolidaySend(ano, {}, now);
    expect(r).toEqual({ ok: true, send: { scheduledAt: new Date("2026-12-31T19:00:00Z"), windowStart: 960, windowEnd: 1080 } });
  });
  it("aceita de 28 a 31/12 e acompanha o horário na faixa", () => {
    const r = resolveHolidaySend(ano, { day: 28, time: "09:30" }, now);
    expect(r).toEqual({ ok: true, send: { scheduledAt: new Date("2026-12-28T12:30:00Z"), windowStart: 570, windowEnd: 1080 } });
  });
  it("depois das 18h a faixa vai até 23:59", () => {
    const r = resolveHolidaySend(ano, { day: 30, time: "20:00" }, now);
    expect(r.ok && [r.send.windowStart, r.send.windowEnd]).toEqual([1200, 1439]);
  });
  it.each([
    [{ day: 27, time: "16:00" }, /entre 28/],
    [{ day: 1, time: "16:00" }, /entre 28/],
    [{ day: "31", time: "16:00" }, /entre 28/],
    [{ day: 31, time: "25:00" }, /inválido/],
    [{ day: 31, time: "16h" }, /inválido/],
    [{ day: 31, time: 1600 }, /inválido/],
    [{ day: 31, time: "23:59" }, /23:58/],
    [{ day: 24, time: "10:00" }, /entre 28/],
  ])("recusa %j", (choice, error) => {
    const r = resolveHolidaySend(ano, choice, now);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(error);
  });
  it("recusa horário que já passou", () => {
    const late = new Date("2026-12-29T12:00:00Z");
    const r = resolveHolidaySend(ano, { day: 28, time: "10:00" }, late);
    expect(!r.ok && r.error).toMatch(/futuro/);
    expect(resolveHolidaySend(ano, { day: 29, time: "09:00" }, late).ok).toBe(false);
    expect(resolveHolidaySend(ano, { day: 29, time: "10:00" }, new Date("2026-12-29T12:59:00Z")).ok).toBe(true);
    expect(resolveHolidaySend(ano, { day: 29, time: "10:00" }, new Date("2026-12-29T13:00:00Z")).ok).toBe(false);
  });
  it("Natal ignora dia e horário e mantém 00:00 até 18h", () => {
    expect(resolveHolidaySend(natal, { day: 28, time: "16:00" }, now)).toEqual({
      ok: true, send: { scheduledAt: new Date("2026-12-25T03:00:00Z"), windowStart: 0, windowEnd: 1080 },
    });
  });
  it("custo: R$ 0,3217 por contato", () => {
    expect(holidayCostCents(500)).toBe(16085);
    expect(holidayCostCents(150)).toBe(4826);
  });
});

describe("agendamento do Ano Novo", () => {
  it("agenda no dia e hora escolhidos e a fila só sai a partir dele", async () => {
    expect(await scheduleHoliday(input({ sendDay: 30, sendTime: "10:00" }))).toEqual({ ok: true, contacts: 1 });
    const { data } = mocks.create.mock.calls[0][0];
    expect(data).toMatchObject({
      id: "data-ano-novo-2027-t1-1-1",
      scheduledAt: new Date("2026-12-30T13:00:00Z"), nextAttemptAt: new Date("2026-12-30T13:00:00Z"),
      timezone: "America/Sao_Paulo", windowStart: 600, windowEnd: 1080,
    });
    expect(nextBroadcastTime(data, new Date("2026-12-30T12:00:00Z"))).toEqual(new Date("2026-12-30T13:00:00Z"));
  });
  it("sem escolha usa 31/12 às 16h", async () => {
    await scheduleHoliday(input());
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({ scheduledAt: new Date("2026-12-31T19:00:00Z"), windowStart: 960 });
  });
  it("dia ou horário inválido não cria nada nem fala com a Meta", async () => {
    const r = await scheduleHoliday(input({ sendDay: 20, sendTime: "16:00" }));
    expect(r.ok).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });
  it("Natal segue às 00:00", async () => {
    await scheduleHoliday(input({}, natal));
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({ scheduledAt: new Date("2026-12-25T03:00:00Z"), windowStart: 0, windowEnd: 1080 });
  });
});
