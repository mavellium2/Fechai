import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BirthdayContact } from "@/modules/crm/birthday-delivery";

const mocks = vi.hoisted(() => ({
  loadBirthdayContact: vi.fn(),
  prepareBirthdayDelivery: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/modules/crm/birthday-delivery", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/crm/birthday-delivery")>(),
  loadBirthdayContact: mocks.loadBirthdayContact,
  prepareBirthdayDelivery: mocks.prepareBirthdayDelivery,
}));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

describe.skipIf(!testUrl)("Lembretes de aniversário do CRM no PostgreSQL", () => {
  const tenantId = `crm-birthday-${randomUUID()}`;
  const otherTenantId = `crm-birthday-disabled-${randomUUID()}`;
  const scheduledTenantId = `crm-birthday-scheduled-${randomUUID()}`;
  const reportTenantId = `crm-birthday-report-${randomUUID()}`;
  const recoveryTenantId = `crm-recovery-${randomUUID()}`;
  let prisma: typeof import("@/lib/prisma").prisma | undefined;
  let scanBirthdayReminders: typeof import("@/modules/crm/birthday-worker").scanBirthdayReminders;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    const databaseName = decodeURIComponent(target.pathname.slice(1));
    if (
      !["postgres:", "postgresql:"].includes(target.protocol) ||
      !loopback.has(target.hostname) ||
      !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(databaseName)
    ) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (
        loopback.has(app.hostname) &&
        (target.port || "5432") === (app.port || "5432") &&
        target.pathname === app.pathname
      ) {
        throw new Error("A base do teste de CRM precisa ser distinta de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl);
    ({ prisma } = await import("@/lib/prisma"));
    ({ scanBirthdayReminders } = await import("@/modules/crm/birthday-worker"));
  });

  afterAll(async () => {
    try {
      await prisma?.tenant.deleteMany({ where: { id: { in: [tenantId, otherTenantId, scheduledTenantId, reportTenantId, recoveryTenantId] } } });
    } finally {
      await prisma?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  it("mostra o retorno só com CRM e automação ativos e atribui um agendamento por envio", async () => {
    const db = prisma!;
    const { computeFinancialSummary, resolveRange } = await import("@/modules/reports/service");
    const tenantId = reportTenantId;
    const at = (hours: number) => new Date(Date.UTC(2026, 8, 1, 12 + hours));
    const summary = (end = "2026-09-30") => computeFinancialSummary(tenantId, resolveRange("mes", "2026-09-01", end));
    await db.tenant.create({ data: { id: tenantId, name: "Relatório de teste", crmEnabled: false } });
    const agent = await db.agent.create({ data: { tenantId, enabled: true, birthdayReminderConfig: { enabled: true } } });
    expect((await summary()).birthdays).toBeNull();
    await db.tenant.update({ where: { id: tenantId }, data: { crmEnabled: true } });
    expect((await summary()).birthdays).toMatchObject({ sent: 0, returnCents: null });

    const lead = await db.lead.create({ data: { tenantId, phone: "5514987650091" } });
    const leadId = lead.id;
    const conversation = await db.conversation.create({ data: { tenantId, leadId, agentId: agent.id } });
    const conversationId = conversation.id;
    const dispatch = { tenantId, conversationId, startsAt: at(0), minutesBefore: 0, state: "sent", acceptedAt: at(0) };
    await db.reminderDispatch.createMany({ data: [
      { ...dispatch, sourceKey: "birthday:sent" },
      { ...dispatch, sourceKey: "birthday:failed", deliveryStatus: "failed" },
      { ...dispatch, sourceKey: "birthday:unknown", state: "unknown" },
      { ...dispatch, sourceKey: "birthday:old", acceptedAt: at(-24) },
      { ...dispatch, sourceKey: "appointment:test" },
    ] });
    const message = { conversationId, role: "user", content: "Teste" };
    await db.message.createMany({ data: [
      { ...message, createdAt: at(-1) },
      { ...message, createdAt: at(1), recoveredAt: at(3) },
      { ...message, createdAt: at(170) },
    ] });
    const booking = { tenantId, leadId, title: "Teste", startsAt: at(72), endsAt: at(73) };
    await db.appointment.createMany({ data: [
      { ...booking, createdAt: at(2) },
      { ...booking, createdAt: at(8), status: "canceled" },
      { ...booking, createdAt: at(169) },
    ] });
    expect((await summary()).birthdays).toMatchObject({ sent: 1, replied: 0, booked: 0 });
    await db.message.createMany({ data: [4, 5].map(hour => ({ ...message, createdAt: at(hour) })) });
    expect((await summary()).birthdays).toMatchObject({ replied: 1, booked: 0 });
    await db.appointment.createMany({ data: [
      { ...booking, createdAt: at(25), attendance: "attended" },
      { ...booking, createdAt: at(26) },
    ] });
    expect((await summary()).birthdays).toMatchObject({ booked: 1, attended: 1, returnCents: null });
    await db.tenantLeadValue.create({ data: { tenantId, startsAt: at(-24), valueCents: 12345 } });
    expect((await summary("2026-09-01")).birthdays).toMatchObject({ booked: 0, returnCents: 0 });
    expect((await summary("2026-09-02")).birthdays).toMatchObject({ booked: 1, attended: 0 });
    expect((await summary()).birthdays).toMatchObject({ sent: 1, replied: 1, booked: 1, attended: 1, returnCents: 12345 });
    await db.conversation.update({ where: { tenantId, id: conversationId }, data: { isTest: true } });
    expect((await summary()).birthdays?.sent).toBe(0);
    await db.agent.update({ where: { tenantId, id: agent.id }, data: { birthdayReminderConfig: { enabled: false } } });
    expect((await summary()).birthdays).toBeNull();
  });

  it("envia uma vez após as 9h locais e mantém respostas incertas fora da fila", async () => {
    const db = prisma!;
    const config = {
      enabled: true,
      text: "Feliz aniversário!",
      metaTemplate: null,
      metaConsentConfirmed: false,
    };
    await db.tenant.createMany({ data: [
      { id: tenantId, name: "CRM de teste", crmEnabled: true, planKey: "PRO" },
      { id: otherTenantId, name: "CRM desligado", crmEnabled: false, planKey: "PRO" },
    ] });
    const agent = await db.agent.create({
      data: { tenantId, enabled: false, isPrimary: true, birthdayReminderConfig: config },
    });
    await db.agent.create({
      data: { tenantId: otherTenantId, isPrimary: true, birthdayReminderConfig: config },
    });

    const phone = "5514987650001";
    const birthday = "2000-02-29";
    await db.lead.create({ data: { tenantId: otherTenantId, phone, birthDate: birthday } });
    const lead = await db.lead.create({ data: { tenantId, phone, birthDate: birthday } });
    const unknown = await db.lead.create({
      data: { tenantId, phone: "5514987650002", birthDate: birthday },
    });
    const differentDay = await db.lead.create({
      data: { tenantId, phone: "5514987650003", birthDate: "2000-02-28" },
    });
    const invalidBirthDate = await db.lead.create({
      data: { tenantId, phone: "5514987650004", birthDate: "2001-02-29" },
    });
    const channel = await db.whatsappInstance.create({
      data: { tenantId, provider: "evolution", externalId: `qr-${tenantId}`, status: "disconnected" },
    });
    const contacts = new Map<string, BirthdayContact>();
    for (const contact of [lead, unknown]) {
      const conversation = await db.conversation.create({
        data: {
          tenantId, agentId: agent.id, leadId: contact.id,
          whatsappProvider: "evolution", whatsappInstanceId: channel.id,
        },
      });
      contacts.set(contact.id, {
        leadId: contact.id, phone: contact.phone, name: contact.name, conversation, hasWhatsappHistory: true,
      });
    }
    mocks.loadBirthdayContact.mockImplementation((id, contact) =>
      id === tenantId ? contacts.get(contact.id) ?? null : null,
    );
    mocks.send.mockImplementation(async (leadId) => {
      if (leadId === unknown.id) throw new Error("Sem confirmação");
      return `message-${leadId}`;
    });
    mocks.prepareBirthdayDelivery.mockImplementation((_id, contact: BirthdayContact) => ({
      provider: "evolution",
      instanceId: channel.id,
      externalId: channel.externalId,
      leadId: contact.leadId,
      phone: contact.phone,
      conversationId: contact.conversation?.id ?? null,
      content: config.text,
      send: () => mocks.send(contact.leadId),
    }));

    const due = new Date("2028-02-29T12:00:00Z");
    await scanBirthdayReminders(due);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.loadBirthdayContact.mock.calls.map(([id]) => id)).not.toContain(tenantId);
    expect(mocks.loadBirthdayContact.mock.calls.map(([id]) => id)).not.toContain(otherTenantId);

    await db.agent.update({ where: { id: agent.id, tenantId }, data: { enabled: true } });
    await scanBirthdayReminders(due);
    expect(mocks.send).not.toHaveBeenCalled();

    await db.whatsappInstance.update({ where: { id: channel.id, tenantId }, data: { status: "connected" } });
    mocks.loadBirthdayContact.mockClear();
    await scanBirthdayReminders(new Date("2028-02-29T11:59:00Z"));
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.loadBirthdayContact.mock.calls.map(([id]) => id)).not.toContain(tenantId);
    await Promise.all([scanBirthdayReminders(due), scanBirthdayReminders(due)]);
    await scanBirthdayReminders(new Date("2028-02-29T13:00:00Z"));
    expect(mocks.send.mock.calls.map(([id]) => id).sort()).toEqual([lead.id, unknown.id].sort());
    expect(mocks.loadBirthdayContact.mock.calls.map(([, contact]) => contact.id)).not.toContain(differentDay.id);
    expect(mocks.loadBirthdayContact.mock.calls.map(([, contact]) => contact.id)).not.toContain(invalidBirthDate.id);

    const dispatches = await db.reminderDispatch.findMany({
      where: { tenantId, sourceKey: { startsWith: "birthday:" } },
      select: { state: true, messageId: true },
    });
    expect(dispatches).toHaveLength(2);
    expect(dispatches).toEqual(expect.arrayContaining([
      { state: "sent", messageId: `message-${lead.id}` },
      { state: "unknown", messageId: null },
    ]));
    expect(await db.reminderDispatch.count({ where: { tenantId: otherTenantId } })).toBe(0);
    expect(await db.message.count({
      where: { conversation: { tenantId, leadId: lead.id }, whatsappMessageId: `message-${lead.id}` },
    })).toBe(1);

    mocks.loadBirthdayContact.mockClear();
    await scanBirthdayReminders(new Date("2029-02-28T12:00:00Z"));
    expect(mocks.loadBirthdayContact.mock.calls.map(([, contact]) => contact.id)).not.toContain(lead.id);
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });

  it("recupera uma falta apenas uma vez, protege a edição manual e conta a nova consulta", async () => {
    vi.clearAllMocks();
    const db = prisma!;
    const tenantId = recoveryTenantId;
    const { recoveryConfig } = await import("@/modules/crm/no-show-config");
    const { scanNoShows } = await import("@/modules/crm/no-show-worker");
    const { recoveryTurn } = await import("@/modules/crm/no-show-turn");
    const { runToolHandler } = await import("@/modules/agent-engine/tools");
    const { noShowReport } = await import("@/modules/reports/no-shows");
    const { resolveRange } = await import("@/modules/reports/service");
    const now = Date.now();
    const at = (hours: number) => new Date(now + hours * 3600000);
    const config = { ...recoveryConfig(null), enabled: true, since: at(-12).toISOString() };
    await db.tenant.create({ data: { id: tenantId, name: "Teste de faltas", crmEnabled: true } });
    const agent = await db.agent.create({ data: { tenantId, enabled: true, noShowConfig: config } });
    const channel = await db.whatsappInstance.create({ data: { tenantId, provider: "evolution", externalId: tenantId, status: "connected" } });
    const lead = await db.lead.create({ data: { tenantId, phone: "5514987650017" } });
    const leadId = lead.id;
    const conversation = await db.conversation.create({ data: { tenantId, leadId, agentId: agent.id,
      whatsappProvider: "evolution", whatsappInstanceId: channel.id, agentPaused: true } });
    const conversationId = conversation.id;
    const missed = await db.appointment.create({ data: { tenantId, leadId, title: "Teste",
      startsAt: at(-4), endsAt: at(-3), attendance: "no_show" } });
    mocks.loadBirthdayContact.mockResolvedValue({ leadId, phone: lead.phone, conversation, hasWhatsappHistory: true });
    mocks.send.mockResolvedValue(tenantId);
    mocks.prepareBirthdayDelivery.mockImplementation((_tenant, _contact, c) => ({
      instanceId: channel.id, conversationId, provider: "evolution", content: c.text, send: mocks.send,
    }));
    await scanNoShows(at(-2));
    await db.conversation.update({ where: { tenantId, id: conversationId }, data: { agentPaused: false } });
    await scanNoShows(at(-3));
    expect(mocks.send).not.toHaveBeenCalled();
    await scanNoShows(at(-2));
    await scanNoShows(at(-1));
    expect(mocks.send).toHaveBeenCalledTimes(1);
    await db.message.create({ data: { conversationId, role: "user", content: "Esqueci", createdAt: at(-1) } });
    const turn = await recoveryTurn(tenantId, leadId, conversationId, config);
    expect(turn?.id).toBe(missed.id);
    const ctx = { tenantId, leadId, conversationId, agentId: agent.id, recoveredFromId: turn?.id };
    await runToolHandler("record_absence_reason", ctx, { reason: "Esquecimento" });
    expect((await db.appointment.findFirst({ where: { tenantId, id: missed.id } }))?.noShowReason).toBe("Esquecimento");
    await db.appointment.update({ where: { tenantId, id: missed.id }, data: { noShowReason: "Transporte" } });
    await runToolHandler("record_absence_reason", ctx, { reason: "Financeiro" });
    await db.appointment.create({ data: { tenantId, leadId, title: "Retorno", recoveredFromId: missed.id,
      startsAt: at(-0.5), endsAt: at(0), attendance: "attended" } });
    expect(await recoveryTurn(tenantId, leadId, conversationId, config)).toBeNull();
    expect(await noShowReport(tenantId, resolveRange("tudo"))).toMatchObject({
      missed: 1, sent: 1, replied: 1, booked: 1, attended: 1, reasons: [{ label: "Transporte", value: 1 }],
    });
    await db.agent.update({ where: { tenantId, id: agent.id }, data: { enabled: false } });
  });

  it("respeita o dia e o minuto de cada agente e reserva o ano do aniversário na virada", async () => {
    vi.clearAllMocks();
    const db = prisma!;
    const tenantId = scheduledTenantId;
    const config = { enabled: true, text: "Feliz aniversário!", metaTemplate: null, metaConsentConfirmed: false };
    const earlyConfig = { ...config, dayOffset: -2, sendTime: "15:47" };
    const lateConfig = { ...config, dayOffset: 2, sendTime: "23:59" };
    await db.tenant.create({ data: { id: tenantId, name: "CRM de teste com agendamento", crmEnabled: true, planKey: "PRO" } });
    const earlyAgent = await db.agent.create({ data: { tenantId, isPrimary: true, birthdayReminderConfig: earlyConfig } });
    const lateAgent = await db.agent.create({ data: { tenantId, birthdayReminderConfig: lateConfig } });
    const channel = await db.whatsappInstance.create({
      data: { tenantId, provider: "evolution", externalId: `qr-${tenantId}`, status: "connected" },
    });
    async function createContact(agentId: string, phone: string, birthDate: string): Promise<BirthdayContact> {
      const lead = await db.lead.create({ data: { tenantId, phone, birthDate } });
      const conversation = await db.conversation.create({
        data: { tenantId, agentId, leadId: lead.id, whatsappProvider: "evolution", whatsappInstanceId: channel.id },
      });
      return { leadId: lead.id, phone, name: lead.name, conversation, hasWhatsappHistory: true };
    }
    const early = await createContact(earlyAgent.id, "5514987650011", "2000-01-02");
    const late = await createContact(lateAgent.id, "5514987650012", "2000-12-31");
    const wrongAgent = await createContact(lateAgent.id, "5514987650013", "2000-01-02");
    const contacts = [early, late, wrongAgent];
    mocks.loadBirthdayContact.mockImplementation((id, contact) => id === tenantId
      ? contacts.find((known) => known.leadId === contact.id) ?? null : null);
    mocks.send.mockImplementation(async (leadId) => `message-${leadId}`);
    let closeDayDuringPrep = false;
    mocks.prepareBirthdayDelivery.mockImplementation((_id, contact: BirthdayContact) => {
      if (closeDayDuringPrep && contact.leadId === late.leadId) vi.setSystemTime(new Date("2029-01-03T03:00:00Z"));
      return {
        provider: "evolution",
        instanceId: channel.id,
        externalId: channel.externalId,
        leadId: contact.leadId,
        conversationId: contact.conversation?.id ?? null,
        content: config.text,
        send: () => mocks.send(contact.leadId),
      };
    });

    await scanBirthdayReminders(new Date("2028-12-31T18:46:00Z"));
    expect(mocks.send).not.toHaveBeenCalled();
    await scanBirthdayReminders(new Date("2028-12-31T18:47:00Z"));
    expect(mocks.send.mock.calls.map(([id]) => id)).toEqual([early.leadId]);

    // Passar o envio de dezembro para o dia do aniversário não duplica a ocorrência.
    await db.agent.update({
      where: { tenantId, id: earlyAgent.id },
      data: { birthdayReminderConfig: { ...earlyConfig, dayOffset: 0, sendTime: "09:00" } },
    });
    await scanBirthdayReminders(new Date("2029-01-02T12:00:00Z"));
    await scanBirthdayReminders(new Date("2029-01-03T02:58:00Z"));
    expect(mocks.send).toHaveBeenCalledTimes(1);

    const lateDue = new Date("2029-01-03T02:59:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      closeDayDuringPrep = true;
      vi.setSystemTime(lateDue);
      await scanBirthdayReminders();
      expect(mocks.prepareBirthdayDelivery.mock.calls.some(([, contact]) => contact.leadId === late.leadId)).toBe(true);
      expect(mocks.send).toHaveBeenCalledTimes(1);
    } finally {
      closeDayDuringPrep = false;
      vi.useRealTimers();
    }
    await scanBirthdayReminders(lateDue);
    expect(mocks.send.mock.calls.map(([id]) => id)).toEqual([early.leadId, late.leadId]);
    const rows = await db.reminderDispatch.findMany({
      where: { tenantId, sourceKey: { startsWith: "birthday:" } },
      select: { messageId: true, startsAt: true },
    });
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([
      { messageId: `message-${early.leadId}`, startsAt: new Date("2029-01-01T00:00:00Z") },
      { messageId: `message-${late.leadId}`, startsAt: new Date("2028-01-01T00:00:00Z") },
    ]));
  });
});
