import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Contrato do envio de lembretes: reserva, confere de novo, envia uma vez só e
 * registra. Um erro aqui manda mensagem repetida ou errada a pacientes.
 * As regras de calendário e de canal estão em `agendamento-lembrete` e
 * `clinicorp-lembrete`; aqui importam a ordem e o que acontece quando algo muda.
 */

const log = vi.hoisted(() => [] as string[]);
const db = vi.hoisted(() => ({
  tenantAction: { findMany: vi.fn() }, agent: { findMany: vi.fn() },
  appointment: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  message: { create: vi.fn() }, lead: { findFirst: vi.fn() },
  clinicorpReminder: { findUnique: vi.fn(), upsert: vi.fn() }, reminderDispatch: { updateMany: vi.fn() },
}));
const m = vi.hoisted(() => ({
  claim: vi.fn(), finish: vi.fn(), block: vi.fn(), manual: vi.fn(), handled: vi.fn(),
  campaigns: vi.fn(), pauses: vi.fn(), reconcile: vi.fn(), agendas: vi.fn(), categories: vi.fn(),
  channel: vi.fn(), channels: vi.fn(), setChannel: vi.fn(), send: vi.fn(), template: vi.fn(), connection: vi.fn(),
  blocked: vi.fn(), context: vi.fn(), conversation: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: vi.fn() }));
vi.mock("@/modules/scheduling/reminder-dispatch", () => ({
  claimReminder: m.claim, finishReminder: m.finish, blockReminder: m.block, markReminderManual: m.manual, reminderAlreadyHandled: m.handled,
  reminderSource: (id: string, remote?: string) => remote ? `clinicorp:${remote}` : `appointment:${id}`,
}));
vi.mock("@/modules/campaigns/active", () => ({ loadCampaignReminderOverrides: m.campaigns, loadReminderPauses: m.pauses }));
vi.mock("@/modules/scheduling/clinicorp-reconcile", async (load) => ({
  ...await load<typeof import("@/modules/scheduling/clinicorp-reconcile")>(), reconcileMirroredAppointments: m.reconcile,
}));
vi.mock("@/modules/scheduling/clinicorp", async (load) => ({
  ...await load<typeof import("@/modules/scheduling/clinicorp")>(), listClinicorpAgendas: m.agendas, listClinicorpCategories: m.categories,
}));
vi.mock("@/modules/units/units", async (load) => ({
  ...await load<typeof import("@/modules/units/units")>(), tenantClinicorpBusinesses: async () => [null],
}));
vi.mock("@/modules/whatsapp/meta-config", () => ({
  WHATSAPP_PROVIDER_SELECT: {}, getWhatsAppProviderForInstance: () => ({ isConfigured: () => true, sendMessage: m.send }),
}));
vi.mock("@/modules/whatsapp/instances", async (load) => ({
  ...await load<typeof import("@/modules/whatsapp/instances")>(),
  findWhatsappChannel: m.channel, listWhatsappChannels: m.channels, setConversationChannel: m.setChannel,
}));
vi.mock("@/modules/broadcasts/connection", () => ({ getBroadcastConnection: m.connection }));
vi.mock("@/modules/whatsapp/blocklist", () => ({ isPhoneBlocked: m.blocked }));
vi.mock("@/modules/reports/contact-context-events", () => ({ recordMessageContext: m.context }));
vi.mock("@/modules/agent-engine/conversation", () => ({ getOrCreateConversation: m.conversation }));

import { parseScheduleConfig } from "@/modules/scheduling/config";
import { sendClinicorpConfirmation } from "../workers/follow-up-worker/clinicorp-reminders";
import { scanAndSendReminders } from "../workers/follow-up-worker/reminders";

const NOW = new Date("2026-09-16T12:00:00Z");
const TOMORROW = new Date("2026-09-17T08:00:00Z");
const DAY = 1440;
const claimed = { id: "envio", token: "t", tenantId: "conta" };
const base = {
  timezone: "America/Sao_Paulo", reminderEnabled: true, reminderAudience: "all",
  reminders: [{ minutesBefore: DAY, template: "É amanhã, {{nome}}." }],
};
const configure = (...configs: object[]) => {
  db.tenantAction.findMany.mockReset();
  configs.slice(0, -1).forEach((config) => db.tenantAction.findMany.mockResolvedValueOnce([{ tenantId: "conta", agentId: "ag", config }]));
  db.tenantAction.findMany.mockResolvedValue([{ tenantId: "conta", agentId: "ag", config: configs.at(-1) }]);
};
const appointment = (over: object = {}) => ({
  id: "ap", tenantId: "conta", leadId: "lead", conversationId: "conv", status: "scheduled", startsAt: TOMORROW, remindersSent: [] as number[],
  reminderOverride: null, serviceType: null, clinicorpAppointmentId: null, lead: { phone: "5511999990000", name: "Maria" }, ...over,
});
const agenda = (row: object, latest: object | null = row) => {
  db.appointment.findMany.mockImplementation(async ({ where }) => ("lt" in where.startsAt ? [] : [row]));
  db.appointment.findFirst.mockImplementation(async () => { log.push("releitura"); return latest; });
};
const finished = () => m.finish.mock.calls.map(([, state, data]) => [state, data?.reason]);

beforeEach(() => {
  vi.resetAllMocks();
  log.length = 0;
  const step = (name: string, value?: unknown) => async () => { log.push(name); return value; };
  configure(base);
  db.agent.findMany.mockResolvedValue([{ id: "ag", tenantId: "conta" }]);
  db.appointment.update.mockImplementation(step("marca"));
  db.message.create.mockImplementation(step("conversa", { id: "msg" }));
  db.lead.findFirst.mockResolvedValue(null);
  db.clinicorpReminder.findUnique.mockResolvedValue(null);
  db.clinicorpReminder.upsert.mockImplementation(step("marca"));
  db.reminderDispatch.updateMany.mockResolvedValue({ count: 1 });
  m.claim.mockImplementation(step("reserva", claimed));
  m.finish.mockImplementation(async (_claim, state) => { log.push(`registra:${state}`); });
  m.manual.mockResolvedValue(true);
  m.handled.mockResolvedValue(null);
  m.campaigns.mockResolvedValue(new Map());
  m.pauses.mockResolvedValue(new Map());
  m.reconcile.mockResolvedValue({ status: "idle" });
  m.categories.mockResolvedValue({ ok: true, data: [] });
  const line = { id: "linha", externalId: "inst", status: "connected", provider: "evolution" };
  m.channel.mockResolvedValue(line);
  m.channels.mockResolvedValue([line]);
  m.send.mockImplementation(step("envia", "wamid"));
  m.connection.mockResolvedValue({ provider: { sendBroadcastTemplate: m.template } });
  m.blocked.mockResolvedValue(false);
  m.conversation.mockResolvedValue({ conversation: { id: "conv" } });
  agenda(appointment());
});

describe("consulta da agenda do fechai", () => {
  it("reserva, relê, envia, registra o aceite e só depois grava conversa e consulta", async () => {
    expect(await scanAndSendReminders(NOW)).toEqual({ scanned: 1, sent: 1 });
    expect(log).toEqual(["reserva", "releitura", "envia", "registra:sent", "conversa", "marca"]);
    expect(m.finish).toHaveBeenCalledWith(claimed, "sent", { provider: "evolution", messageId: "wamid", conversationId: "conv", acceptedAt: NOW });
    expect(db.appointment.update).toHaveBeenCalledWith({
      where: { id: "ap", tenantId: "conta" }, data: { remindersSent: { set: [DAY] }, reminderSentAt: NOW },
    });
  });

  it("reserva de outro processo: não envia nem marca", async () => {
    m.claim.mockResolvedValue(null);
    expect((await scanAndSendReminders(NOW)).sent).toBe(0);
    expect(log).toEqual([]);
  });

  it("já tratado: fecha com a hora do aceite, sem reservar", async () => {
    const acceptedAt = new Date("2026-09-16T11:00:00Z");
    m.handled.mockResolvedValue({ acceptedAt });
    await scanAndSendReminders(NOW);
    expect(log).toEqual(["marca"]);
    expect(db.appointment.update.mock.calls[0][0].data.reminderSentAt).toBe(acceptedAt);
  });

  it.each([
    ["a consulta sumiu ou foi remarcada", null],
    ["o telefone mudou", appointment({ lead: { phone: "5511888880000", name: "Maria" } })],
    ["o contato mudou", appointment({ leadId: "outro" })],
    ["o lembrete próprio mudou", appointment({ reminderOverride: [] })],
    ["o tipo mudou", appointment({ serviceType: "Retorno" })],
    ["passou a ser do Clinicorp", appointment({ clinicorpAppointmentId: "9" })],
  ])("depois da reserva, %s: bloqueia sem enviar", async (_name, latest) => {
    agenda(appointment(), latest);
    await scanAndSendReminders(NOW);
    expect(log).toEqual(["reserva", "releitura", "registra:blocked"]);
    expect(finished()).toEqual([["blocked", "A configuração ou a consulta mudou. Confira os dados antes do envio."]]);
  });

  it("depois da reserva, configuração alterada ou número bloqueado: não envia", async () => {
    configure(base, { ...base, reminders: [{ minutesBefore: DAY, template: "Outro texto." }] });
    await scanAndSendReminders(NOW);
    configure(base);
    m.blocked.mockResolvedValueOnce(false).mockResolvedValue(true);
    await scanAndSendReminders(NOW);
    expect(m.send).not.toHaveBeenCalled();
    expect(finished().map(([state]) => state)).toEqual(["blocked", "blocked"]);
  });

  it.each([
    ["erro no envio", () => m.send.mockRejectedValue(new Error("tempo esgotado"))],
    ["resposta sem identificador", () => m.send.mockResolvedValue(null)],
  ])("%s: fica incerto e não é marcado como enviado", async (_name, arrange) => {
    arrange();
    expect((await scanAndSendReminders(NOW)).sent).toBe(0);
    expect(finished()[0][0]).toBe("unknown");
    expect(db.message.create).not.toHaveBeenCalled();
    expect(db.appointment.update).not.toHaveBeenCalled();
  });

  it("vários vencidos: sai só o mais próximo e os outros fecham juntos", async () => {
    const reminders = [{ minutesBefore: DAY, template: "Véspera." }, { minutesBefore: 1200, template: "Vinte horas." }];
    configure({ ...base, reminders });
    await scanAndSendReminders(NOW);
    expect(m.send).toHaveBeenCalledExactlyOnceWith("inst", "5511999990000", "Vinte horas.");
    expect(db.appointment.update.mock.calls[0][0].data.remindersSent.set.sort()).toEqual([1200, DAY]);
  });

  it("sem telefone ou sem texto: fecha sem reservar e sem registrar envio", async () => {
    agenda(appointment({ lead: { phone: "", name: "Maria" } }));
    await scanAndSendReminders(NOW);
    configure({ ...base, reminders: [{ minutesBefore: DAY, template: "{{local}}" }] });
    agenda(appointment());
    await scanAndSendReminders(NOW);
    expect(log).toEqual(["marca", "marca"]);
    expect(db.appointment.update.mock.calls.every(([arg]) => !("reminderSentAt" in arg.data))).toBe(true);
  });

  it("campanhas ilegíveis: não envia a quem tem lead; o envio da equipe passa", async () => {
    m.campaigns.mockRejectedValue(new Error("banco fora"));
    await scanAndSendReminders(NOW);
    expect(log).toEqual([]);
    const target = { tenantId: "conta", id: "ap", startsAt: TOMORROW, appointmentWhere: {}, operation: "send" as const, userId: "u" };
    expect(await scanAndSendReminders(NOW, target)).toEqual({ scanned: 1, sent: 1 });
    expect(m.pauses).toHaveBeenCalledOnce();
  });

  it("registro manual: só marca quando a equipe conseguiu registrar", async () => {
    const target = { tenantId: "conta", id: "ap", startsAt: TOMORROW, appointmentWhere: {}, operation: "manual" as const, userId: "u" };
    m.manual.mockResolvedValueOnce(false);
    await scanAndSendReminders(NOW, target);
    expect(log).toEqual([]);
    await scanAndSendReminders(NOW, target);
    expect(log).toEqual(["marca"]);
    expect(m.reconcile).not.toHaveBeenCalled();
  });
});

describe("consulta espelhada no Clinicorp", () => {
  const mirrored = appointment({ clinicorpAppointmentId: "9" });
  const reading = (missing: string[], unverified: string[]) => ({ status: "ok", missing: new Set(missing), unverified: new Set(unverified) });

  it.each([
    ["Clinicorp fora do ar", { status: "unavailable" }, 0],
    ["consulta não conferida", reading([], ["ap"]), 0],
    ["consulta ausente de lá", reading(["ap"], []), 1],
  ])("%s: não reserva nem marca", async (_name, result, blocks) => {
    agenda(mirrored);
    m.reconcile.mockResolvedValue(result);
    await scanAndSendReminders(NOW);
    expect(log).toEqual([]);
    expect(m.block).toHaveBeenCalledTimes(blocks);
  });

  describe("com regra por profissional", () => {
    const monday = new Date("2026-12-07T17:30:00Z");
    const sunday = new Date("2026-12-06T13:00:00Z");
    const item = (over: object = {}) => ({ id: "9", startsAt: monday, professionalId: "200", categoryId: "2", ...over });
    beforeEach(() => {
      configure({ ...base, clinicorpReminderRule: { enabled: true, weekday: 1, sendTime: "10:00", categoryMode: "exclude", categories: ["Avaliação"],
        professionals: [{ id: "200", label: "Dra. B" }], template: "Consulta com {{profissional}}." } });
      agenda({ ...mirrored, startsAt: monday });
      m.categories.mockResolvedValue({ ok: true, data: [{ id: "2", name: "Ortodontia" }] });
    });

    it("usa o texto da regra e confere a agenda de novo depois da reserva", async () => {
      m.agendas.mockResolvedValue({ status: "ok", items: [item()] });
      expect((await scanAndSendReminders(sunday)).sent).toBe(1);
      expect(m.send).toHaveBeenCalledWith("inst", "5511999990000", "Consulta com Dra. B.");
      expect(m.agendas.mock.calls.map((call) => call[5])).toEqual([{ fresh: false }, { fresh: true }]);
    });

    it.each([
      ["cancelada", { canceled: true }], ["remarcada", { startsAt: sunday }], ["outro profissional", { professionalId: "300" }], ["outra categoria", { categoryId: "3" }],
    ])("%s depois da reserva: bloqueia", async (_name, change) => {
      m.agendas.mockResolvedValueOnce({ status: "ok", items: [item()] }).mockResolvedValue({ status: "ok", items: [item(change)] });
      await scanAndSendReminders(sunday);
      expect(finished()).toEqual([["blocked", "A consulta mudou ou não pôde ser conferida no Clinicorp."]]);
      expect(m.send).not.toHaveBeenCalled();
    });

    it("sem conseguir ler a agenda, espera sem cair no lembrete geral", async () => {
      m.agendas.mockRejectedValue(new Error("fora"));
      expect((await scanAndSendReminders(sunday)).sent).toBe(0);
      expect(log).toEqual([]);
    });
  });
});

describe("consulta direta do Clinicorp", () => {
  const item = { id: "9", startsAt: TOMORROW, endsAt: null, patientName: "Maria", phone: "11999990000", professional: null, notes: null } as never;
  const known = (over: object = {}) => db.lead.findFirst.mockResolvedValue({
    id: "lead", phone: "5511999990000", isTest: false,
    conversation: { id: "conv", lastInboundAt: NOW, followUpReason: null, variables: {}, whatsappProvider: "evolution", whatsappInstanceId: null, ...over },
  });
  const confirm = (options: object = {}) => sendClinicorpConfirmation("conta", item, parseScheduleConfig(base), { now: NOW, ...options });
  beforeEach(() => {
    known();
    m.agendas.mockImplementation(async () => { log.push("releitura"); return { status: "ok", items: [item] }; });
  });

  it("reserva, relê, envia, registra o aceite e só depois grava conversa e consulta", async () => {
    expect(await confirm()).toEqual({ sent: true, reason: "sent" });
    expect(log).toEqual(["reserva", "releitura", "envia", "registra:sent", "conversa", "marca"]);
  });

  it("histórico que falha não desfaz o envio aceito", async () => {
    db.message.create.mockRejectedValue(new Error("banco fora"));
    expect(await confirm()).toEqual({ sent: true, reason: "sent" });
    expect(log.at(-1)).toBe("marca");
  });

  it("reserva ocupada, já tratado e contato que pediu para parar não enviam", async () => {
    m.claim.mockResolvedValueOnce(null);
    expect((await confirm()).reason).toBe("busy");
    m.handled.mockResolvedValueOnce({ acceptedAt: null });
    expect((await confirm()).reason).toBe("handled");
    known({ followUpReason: "stop" });
    expect((await confirm()).reason).toBe("stop");
    expect(m.send).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("canal que caiu depois da reserva: bloqueia sem trocar de número", async () => {
    m.channels.mockResolvedValueOnce([{ id: "linha", externalId: "inst", status: "connected", provider: "evolution" }]).mockResolvedValue([]);
    expect((await confirm()).reason).toBe("channel");
    expect(log).toEqual(["reserva", "registra:blocked"]);
  });

  it.each([
    ["erro no envio", () => m.send.mockRejectedValue(new Error("tempo esgotado"))],
    ["resposta sem identificador", () => m.send.mockResolvedValue(null)],
  ])("%s: fica incerto e não é marcado", async (_name, arrange) => {
    arrange();
    expect((await confirm()).reason).toBe("unknown");
    expect(finished()[0][0]).toBe("unknown");
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("registro manual não envia, e só marca se a equipe conseguiu registrar", async () => {
    m.manual.mockResolvedValueOnce(false);
    expect((await confirm({ operation: "manual", userId: "u" })).reason).toBe("busy");
    expect((await confirm({ operation: "manual", userId: "u" })).reason).toBe("manual");
    expect(log).toEqual(["marca"]);
  });
});
