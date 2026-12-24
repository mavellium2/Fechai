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
import { holidayPreview, scheduleHoliday } from "@/modules/broadcasts/holiday-greetings";
import { findHoliday, holidayBody, HOLIDAY_BUTTONS, nextHolidayDate } from "@/modules/broadcasts/holidays";
import { nextBroadcastTime } from "@/modules/broadcasts/schedule";
import { templatesStillApproved, supportedTemplate, type BroadcastTemplate } from "@/modules/whatsapp/template";
import { templatePayload, validateTemplateDraft } from "@/modules/whatsapp/template-draft";

const natal = findHoliday("natal")!;
const now = new Date("2026-12-24T13:00:00Z");
const lead = (phone: string, followUpReason: string | null = null) => ({ phone, name: "Ana", conversation: { followUpReason } });
const input = (phones: string[]) => ({
  tenantId: "t1", userId: "u1", label: "dono", holiday: natal, signature: "Clínica", phones, now,
  tenantConnection: {
    phoneNumberId: "p1", displayPhone: null,
    provider: { listManagedTemplates: mocks.list, createMessageTemplate: mocks.createTemplate },
  } as unknown as BroadcastConnection,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.leads.mockResolvedValue([lead("5511987654321"), lead("5511987654322")]);
  mocks.campaigns.mockResolvedValue([]);
  mocks.create.mockResolvedValue({});
  mocks.recent.mockResolvedValue([]);
  mocks.blocked.mockResolvedValue(new Set());
  mocks.list.mockResolvedValue([]);
  mocks.createTemplate.mockResolvedValue({ id: "m1", status: "PENDING", category: "MARKETING" });
});

describe("calendário", () => {
  it("Natal de 2026 sai à meia-noite de Brasília", () => {
    expect(nextHolidayDate(natal, now)).toEqual({ year: 2026, startsAt: new Date("2026-12-25T03:00:00Z") });
  });
  it("vale até as 18h do dia e depois passa para o ano seguinte", () => {
    expect(nextHolidayDate(natal, new Date("2026-12-25T20:59:00Z")).year).toBe(2026);
    expect(nextHolidayDate(natal, new Date("2026-12-25T21:00:00Z")).year).toBe(2027);
  });
  it("Ano Novo (2027) sai por padrão em 31/12 às 16h de Brasília", () => {
    expect(nextHolidayDate(findHoliday("ano-novo")!, now)).toEqual({ year: 2027, startsAt: new Date("2026-12-31T19:00:00Z") });
  });
});

describe("contatos", () => {
  it("consulta só a conta e tira bloqueado, pedido de parada, repetido e telefone inválido", async () => {
    mocks.leads.mockResolvedValue([
      lead("5511987654321"), lead("551187654321"), lead("5511987654322", "stop"), lead("5511987654323"), lead("web:abc"),
    ]);
    mocks.blocked.mockResolvedValue(new Set(["1187654323"]));
    const { contacts } = await holidayPreview("t1");
    expect(contacts.map((c) => c.phone)).toEqual(["5511987654321"]);
    expect(mocks.leads.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", isTest: false, optOutAt: null, disqualifiedAt: null });
  });
});

describe("ativação", () => {
  it("cria o modelo e agenda o disparo na fila", async () => {
    expect(await scheduleHoliday(input(["5511987654321", "5511987654322"]))).toEqual({ ok: true, contacts: 2 });
    const { data } = mocks.create.mock.calls[0][0];
    expect(data).toMatchObject({
      id: "data-natal-2026-t1-1-1", tenantId: "t1", status: "queued", confirmedBy: "u1", phoneNumberId: "p1",
      scheduledAt: new Date("2026-12-25T03:00:00Z"), nextAttemptAt: new Date("2026-12-25T03:00:00Z"),
    });
    // O worker só envia dentro da faixa: nada antes da meia-noite.
    expect(nextBroadcastTime(data, new Date("2026-12-25T02:59:00Z"))).toEqual(new Date("2026-12-25T03:00:00Z"));
  });
  it("o que fica salvo é igual ao que a Meta devolve aprovado", async () => {
    await scheduleHoliday(input(["5511987654321"]));
    const saved = mocks.create.mock.calls[0][0].data.template as BroadcastTemplate;
    const approved = supportedTemplate({ ...mocks.createTemplate.mock.calls[0][0], id: "m1", status: "APPROVED" })!;
    expect(templatesStillApproved([saved], [approved])).toBe(true);
    expect(templatesStillApproved([saved], [])).toBe(false);
  });
  it("só recebe quem foi revisado e ainda pode receber", async () => {
    expect(await scheduleHoliday(input(["5511987654322", "5511900000000"]))).toEqual({ ok: true, contacts: 1 });
    expect(mocks.create.mock.calls[0][0].data.recipients.createMany.data[0].phone).toBe("5511987654322");
  });
  it("não duplica quando já está ativa e permite ativar depois de cancelar", async () => {
    const row = { id: "data-natal-2026-t1-1-1", error: null, template: { id: "m1" }, _count: { recipients: 1 } };
    mocks.campaigns.mockResolvedValue([{ ...row, status: "queued" }]);
    expect((await scheduleHoliday(input(["5511987654321"]))).ok).toBe(false);
    expect(mocks.createTemplate).not.toHaveBeenCalled();
    mocks.campaigns.mockResolvedValue([{ ...row, status: "cancelled" }]);
    expect((await scheduleHoliday(input(["5511987654321"]))).ok).toBe(true);
    expect(mocks.create.mock.calls[0][0].data.id).toBe("data-natal-2026-t1-2-1");
  });
  it("reaproveita o modelo igual e troca o nome se o recusado já existe", async () => {
    const same = { id: "m9", name: "feliz_natal", language: "pt_BR", category: "MARKETING", header: "", headerMedia: null, footer: "", body: holidayBody(natal, "Clínica"), buttons: HOLIDAY_BUTTONS, rejectedReason: null };
    mocks.list.mockResolvedValue([{ ...same, status: "APPROVED" }]);
    await scheduleHoliday(input(["5511987654321"]));
    expect(mocks.createTemplate).not.toHaveBeenCalled();
    mocks.list.mockResolvedValue([{ ...same, status: "REJECTED" }]);
    await scheduleHoliday(input(["5511987654321"]));
    expect(mocks.createTemplate.mock.calls[0][0].name).toBe("feliz_natal_v2");
  });
  it("divide em disparos de até 1.000", async () => {
    const phones = Array.from({ length: 1001 }, (_, i) => `55119${80000000 + i}`);
    mocks.leads.mockResolvedValue(phones.map((p) => lead(p)));
    expect(await scheduleHoliday(input(phones))).toEqual({ ok: true, contacts: 1001 });
    expect(mocks.create.mock.calls.map(([c]) => c.data.recipients.createMany.data.length)).toEqual([1000, 1]);
  });
});

it("o modelo passa na validação do editor", () => {
  const checked = validateTemplateDraft({ name: "feliz_natal", category: "MARKETING", body: holidayBody(natal, "Clínica"), buttons: HOLIDAY_BUTTONS, examples: [] });
  expect(checked.ok && templatePayload(checked.draft).components).toHaveLength(2);
});
