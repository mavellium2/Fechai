import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lembretes das consultas marcadas direto no Clinicorp.
 *
 * Pedido da clínica: essas pessoas também precisam ser lembradas — mas o
 * primeiro contato só pela API oficial da Meta, nunca pelo Evolution, por causa
 * do risco de bloqueio do número.
 */

const db = vi.hoisted(() => ({
  // Sem campanha: o lead segue a agenda normal (ver modules/campaigns/active.ts).
  campaignLead: { findMany: vi.fn() },
  campaignOverride: { findMany: async () => [] },
  // Pausa de lembretes da conta (campanha): sem campanha, nada pausado.
  campaign: { findMany: vi.fn(async (): Promise<unknown[]> => []) },
  tenantAction: { findMany: vi.fn() },
  reminderReceipt: { deleteMany: vi.fn() },
  agent: { findMany: vi.fn() },
  whatsappInstance: { findMany: vi.fn() },
  clinicorpReminder: { deleteMany: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() },
  appointment: { findMany: vi.fn() },
  lead: { findFirst: vi.fn(), updateMany: vi.fn() },
  message: { create: vi.fn() },
  conversation: { update: vi.fn() },
}));
const clinicorp = vi.hoisted(() => {
  const listClinicorpAgenda = vi.fn();
  return {
    listClinicorpAgenda,
    listClinicorpCategories: vi.fn(),
    listClinicorpAgendas: vi.fn((tenantId: string, from: string, to: string, tz: string, _businesses: unknown, options?: unknown) =>
      listClinicorpAgenda(tenantId, from, to, tz, options)),
  };
});
const meta = vi.hoisted(() => ({ getBroadcastConnection: vi.fn(), sendBroadcastTemplate: vi.fn() }));
const evolution = vi.hoisted(() => ({ isConfigured: vi.fn(() => true), sendMessage: vi.fn() }));
const blocklist = vi.hoisted(() => ({ isPhoneBlocked: vi.fn() }));
const conversations = vi.hoisted(() => ({ getOrCreateConversation: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/scheduling/clinicorp", () => ({
  ...clinicorp,
  CLINICORP_UNNAMED_PATIENT: "Paciente sem nome",
}));
vi.mock("@/modules/units/units", async () => (await import("./helpers/units-mock")).unitsMock());
vi.mock("@/modules/broadcasts/connection", () => ({ getBroadcastConnection: meta.getBroadcastConnection }));
vi.mock("@/modules/whatsapp/meta-config", () => ({
  WHATSAPP_PROVIDER_SELECT: {},
  getWhatsAppProviderForInstance: () => evolution,
}));
vi.mock("@/modules/whatsapp/blocklist", () => blocklist);
vi.mock("@/modules/agent-engine/conversation", () => conversations);

vi.mock("@/modules/scheduling/reminder-dispatch", () => ({
  blockReminder: vi.fn(), claimReminder: vi.fn(async () => ({ id: "dispatch", token: "token", tenantId: "tenant-1" })),
  finishReminder: vi.fn(), markReminderManual: vi.fn(async () => true), reminderAlreadyHandled: vi.fn(async () => null),
  reminderSource: (id: string, remote?: string) => remote ? `clinicorp:${remote}` : `appointment:${id}`,
}));

import { clinicorpWhatsappPhone, scanAndSendClinicorpReminders, sendClinicorpConfirmation } from "../workers/follow-up-worker/clinicorp-reminders";
import { blockReminder, finishReminder } from "@/modules/scheduling/reminder-dispatch";
import { createQrRiskAcceptance } from "@/modules/scheduling/qr-risk-terms";
import { parseScheduleConfig } from "@/modules/scheduling/config";
import { validateMetaReminderTemplate, type MetaReminderTemplate } from "@/modules/scheduling/meta-reminder";

const CONTA = "tenant-1";
const AGORA = new Date("2026-09-28T12:00:00.000Z"); // 09:00 em Brasília
const UM_DIA = 24 * 60;
const TEMPLATE = {
  id: "tpl-1", name: "lembrete_consulta", language: "pt_BR",
  body: "Olá {{1}}, sua consulta é {{2}} às {{3}}.", header: "", footer: "",
  parameterCount: 3, variables: ["nome", "data", "hora"],
};
// Amanhã às 08:00 de Brasília: o "1 dia antes" venceu às 08:00 de hoje.
const consulta = (over: Record<string, unknown> = {}) => ({
  id: "4791226171916288", startsAt: new Date("2026-09-29T11:00:00.000Z"), endsAt: null,
  patientName: "Maria Souza", phone: "14991406457", professional: null, notes: null, ...over,
});

let config: Record<string, unknown>;
const provider = (kind: "meta" | "evolution") =>
  db.whatsappInstance.findMany.mockResolvedValue([{ status: "connected", provider: kind, externalId: "inst-1" }]);
const upserts = () => db.clinicorpReminder.upsert.mock.calls.map(([arg]) => arg);

beforeEach(() => {
  vi.clearAllMocks();
  db.campaignLead.findMany.mockResolvedValue([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
  config = {
    timezone: "America/Sao_Paulo",
    reminderEnabled: true,
    reminders: [{ minutesBefore: UM_DIA, template: "Oi {{nome}}! Sua consulta é {{data}} às {{hora}}." }],
    metaReminderTemplate: TEMPLATE,
  };
  db.tenantAction.findMany.mockImplementation(async () => [{ tenantId: CONTA, agentId: "agente-1", config }]);
  db.agent.findMany.mockResolvedValue([{ id: "agente-1", tenantId: CONTA }]);
  db.clinicorpReminder.deleteMany.mockResolvedValue({ count: 0 });
  db.clinicorpReminder.findMany.mockResolvedValue([]);
  db.clinicorpReminder.findUnique.mockImplementation(async () => (await db.clinicorpReminder.findMany()).find((r: { clinicorpAppointmentId: string }) => r.clinicorpAppointmentId === consulta().id) ?? null);
  db.clinicorpReminder.upsert.mockResolvedValue({});
  db.appointment.findMany.mockResolvedValue([]);
  db.lead.findFirst.mockResolvedValue(null);
  db.message.create.mockResolvedValue({});
  db.conversation.update.mockResolvedValue({});
  clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta()], skipped: 0 });
  clinicorp.listClinicorpCategories.mockResolvedValue({ ok: true, data: [{ id: "1", name: "Avaliação" }, { id: "2", name: "Ortodontia" }] });
  meta.getBroadcastConnection.mockResolvedValue({ provider: { sendBroadcastTemplate: meta.sendBroadcastTemplate } });
  meta.sendBroadcastTemplate.mockResolvedValue("wamid-1");
  evolution.sendMessage.mockResolvedValue("key-1");
  blocklist.isPhoneBlocked.mockResolvedValue(false);
  conversations.getOrCreateConversation.mockResolvedValue({ lead: {}, conversation: { id: "conversa-nova" } });
  provider("meta");
});

describe("cancelados preservados na agenda", () => {
  it("não envia lembrete nem cria controle de envio para consulta cancelada", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ canceled: true })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0, scanned: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });
});

describe("somente avaliações do Clinicorp", () => {
  beforeEach(() => {
    config.reminderAudience = "selected_types";
    config.reminderTypes = ["Avaliação"];
  });
  it("envia só à avaliação identificada por id, sem usar notas ou o nome do paciente", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [
      consulta({ id: "10", categoryId: "1" }),
      consulta({ id: "11", categoryId: "2", notes: "Avaliação" }),
      consulta({ id: "12", category: "Reavaliação" }),
      consulta({ id: "13", notes: "Avaliação" }),
      consulta({ id: "14", category: "Cirurgia" }),
    ] });
    const result = await scanAndSendClinicorpReminders(AGORA);
    expect(result).toMatchObject({ sent: 1, typeSkipped: 4, unknownTypeSkipped: 1 });
    expect(meta.sendBroadcastTemplate).toHaveBeenCalledTimes(1);
    expect(upserts()).toHaveLength(1);
    expect(upserts()[0].create.clinicorpAppointmentId).toBe("10");
  });
  it("aceita descrição explícita normalizada, sem consultar categorias à toa", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ category: " AVALIACAO " })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 1 });
    expect(clinicorp.listClinicorpCategories).not.toHaveBeenCalled();
  });
  it.each([{ ok: false, error: "Indisponível" }, { ok: true, data: [] }])("sem resolver o id não usa descrição como fallback: %j", async (categories) => {
    clinicorp.listClinicorpCategories.mockResolvedValue(categories);
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ categoryId: "1", category: "Avaliação" })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0, unknownTypeSkipped: 1 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });
  it("também filtra no Evolution mesmo para quem já conversou", async () => {
    provider("evolution");
    db.lead.findFirst.mockResolvedValue({ conversation: { id: "conv", lastInboundAt: AGORA, followUpReason: null } });
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ category: "Ortodontia" })] });
    await scanAndSendClinicorpReminders(AGORA);
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(db.lead.findFirst).not.toHaveBeenCalled();
  });
  it("não reenvia avaliação já lembrada", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ categoryId: "1" })] });
    db.clinicorpReminder.findMany.mockResolvedValue([{ clinicorpAppointmentId: consulta().id, startsAt: consulta().startsAt, remindersSent: [UM_DIA] }]);
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
});

describe("template da Meta na config", () => {
  it("guarda o template válido e descarta o incompleto, sem quebrar a config antiga", () => {
    expect(parseScheduleConfig({ metaReminderTemplate: TEMPLATE }).metaReminderTemplate).toMatchObject({ name: "lembrete_consulta" });
    // Uma variável para dois `{{n}}`: a Meta recusaria cada envio.
    expect(parseScheduleConfig({ metaReminderTemplate: { ...TEMPLATE, variables: ["nome"] } })).not.toHaveProperty("metaReminderTemplate");
    expect(parseScheduleConfig({ metaReminderTemplate: { ...TEMPLATE, variables: ["nome", "data", "medico"] } })).not.toHaveProperty("metaReminderTemplate");
    expect(parseScheduleConfig({})).not.toHaveProperty("metaReminderTemplate");
  });

  it("recusa {{local}} com o local da consulta em branco", () => {
    const template = { ...TEMPLATE, variables: ["nome", "data", "local"] } as MetaReminderTemplate;
    expect(validateMetaReminderTemplate(template, { location: "" })).toMatch(/Local ou formato/);
    expect(validateMetaReminderTemplate(template, { location: "no consultório" })).toBeNull();
  });
});

describe("lembrete por profissional na véspera", () => {
  const sunday = new Date("2026-12-06T13:00:00.000Z");
  const monday = new Date("2026-12-07T17:30:00.000Z");
  const model = { ...TEMPLATE, id: "tpl-professional", name: "confirmacao_consulta_profissional",
    body: "Sua consulta é amanhã com {{1}} às {{2}}.", parameterCount: 2, variables: ["profissional", "hora"] };

  beforeEach(() => {
    config.reminderAudience = "selected_types";
    config.reminderTypes = ["Avaliação"];
    config.reminders = [{ minutesBefore: UM_DIA, sendTime: "08:30", template: "Lembrete de avaliação." }];
    config.clinicorpReminderRule = {
      enabled: true, weekday: 1, sendTime: "10:00", categoryMode: "exclude", categories: ["Avaliação"],
      professionals: [{ id: "100", label: "Dr. A" }, { id: "200", label: "Dra. B" }],
      template: "Sua consulta é amanhã com {{profissional}} às {{hora}}.", metaTemplate: model,
    };
  });

  it("envia as duas variantes e usa o modelo geral na avaliação", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      consulta({ id: "110", startsAt: monday, categoryId: "2", professionalId: "100" }),
      consulta({ id: "111", startsAt: monday, categoryId: "2", professionalId: "200" }),
      consulta({ id: "112", startsAt: monday, categoryId: "1", professionalId: "200" }),
      consulta({ id: "113", startsAt: monday, categoryId: "2" }),
      consulta({ id: "114", startsAt: monday, categoryId: "2", professionalId: "300" }),
      consulta({ id: "115", startsAt: monday, categoryId: "3", professionalId: "200" }),
    ] });
    expect(await scanAndSendClinicorpReminders(sunday)).toMatchObject({ sent: 3 });
    expect(meta.sendBroadcastTemplate.mock.calls.map(([, template, params]) => [template.name, params])).toEqual([
      [model.name, ["Dr. A", "14:30"]],
      [model.name, ["Dra. B", "14:30"]],
      [TEMPLATE.name, ["Maria Souza", expect.any(String), "14:30"]],
    ]);
  });

  it("quem recebe a confirmação de clínico geral sem nunca ter escrito vira paciente da casa", async () => {
    conversations.getOrCreateConversation.mockResolvedValue({ lead: { id: "lead-novo" }, conversation: { id: "conversa-nova", lastInboundAt: null } });
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      consulta({ id: "110", startsAt: monday, categoryId: "2", professionalId: "100" }),
    ] });
    expect(await scanAndSendClinicorpReminders(sunday)).toMatchObject({ sent: 1 });
    expect(db.lead.updateMany).toHaveBeenCalledWith({ where: { tenantId: CONTA, id: "lead-novo", patientSince: null }, data: { patientSince: sunday } });
  });

  it("quem já conversou com a clínica continua lead; a avaliação não marca ninguém", async () => {
    db.lead.findFirst.mockResolvedValue({ id: "lead-antigo", phone: "5514991406457",
      conversation: { id: "c", lastInboundAt: new Date("2026-11-01T12:00:00Z"), whatsappProvider: "meta" } });
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      consulta({ id: "110", startsAt: monday, categoryId: "2", professionalId: "100" }),
    ] });
    expect(await scanAndSendClinicorpReminders(sunday)).toMatchObject({ sent: 1 });
    db.lead.findFirst.mockResolvedValue(null);
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      consulta({ id: "112", startsAt: monday, categoryId: "1", professionalId: "200" }),
    ] });
    expect(await scanAndSendClinicorpReminders(sunday)).toMatchObject({ sent: 1 });
    expect(db.lead.updateMany).not.toHaveBeenCalled();
  });

  it.each(["2026-12-06T12:59:00Z", "2026-12-07T13:00:00Z"])("não envia fora da janela de domingo às 10h (%s)", async (now) => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      consulta({ startsAt: monday, categoryId: "2", professionalId: "200" }),
    ] });
    expect(await scanAndSendClinicorpReminders(new Date(now))).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("não envia na véspera de consultas de outro dia da semana", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      consulta({ startsAt: new Date("2026-12-08T17:30:00Z"), categoryId: "2", professionalId: "200" }),
    ] });
    expect(await scanAndSendClinicorpReminders(new Date("2026-12-07T13:00:00Z"))).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("reconfere o profissional quando a recepção altera a consulta antes do envio", async () => {
    const item = consulta({ startsAt: monday, categoryId: "2", professionalId: "200" });
    clinicorp.listClinicorpAgenda
      .mockResolvedValueOnce({ status: "ok", skipped: 0, items: [item] })
      .mockResolvedValueOnce({ status: "ok", skipped: 0, items: [{ ...item, professionalId: "100" }] });
    expect(await scanAndSendClinicorpReminders(sunday)).toMatchObject({ sent: 0 });
    expect(finishReminder).toHaveBeenCalledWith(expect.anything(), "blocked", expect.anything());
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
});

describe("telefone do Clinicorp", () => {
  it.each([
    ["14991406457", "5514991406457"],
    ["+55 (14) 98187-2315", "5514981872315"],
    ["5514981792434", "5514981792434"],
    ["014 99140-6457", "5514991406457"],
    ["1433221100", "551433221100"],
  ])("%s vira %s", (raw, phone) => expect(clinicorpWhatsappPhone(raw)).toBe(phone));

  it.each([null, "", "123", "abc"])("recusa %j", (raw) => expect(clinicorpWhatsappPhone(raw)).toBeNull());
});

describe("pela Meta", () => {
  it("manda o template a quem nunca conversou e grava na conversa", async () => {
    const result = await scanAndSendClinicorpReminders(AGORA);

    expect(result).toMatchObject({ sent: 1 });
    const [phone, template, params] = meta.sendBroadcastTemplate.mock.calls[0];
    expect(phone).toBe("5514991406457");
    expect(template).toMatchObject({ name: "lembrete_consulta" });
    expect(params[0]).toBe("Maria Souza");
    expect(params[2]).toBe("08:00");
    expect(conversations.getOrCreateConversation).toHaveBeenCalledWith(CONTA, "5514991406457", "Maria Souza");
    expect(db.message.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      conversationId: "conversa-nova", role: "assistant", whatsappMessageId: "wamid-1",
      content: expect.stringContaining("Olá Maria Souza"),
    }) });
    expect(upserts()[0]).toMatchObject({ create: { remindersSent: [UM_DIA], reminderSentAt: AGORA } });
    // Relê o Clinicorp de verdade, do dia de hoje em diante.
    expect(clinicorp.listClinicorpAgenda).toHaveBeenCalledWith(CONTA, "2026-09-28", expect.any(String), "America/Sao_Paulo", { fresh: true });
  });

  it("sem template escolhido, lê a agenda para mostrar o impedimento e não envia", async () => {
    delete config.metaReminderTemplate;
    await scanAndSendClinicorpReminders(AGORA);
    expect(clinicorp.listClinicorpAgenda).toHaveBeenCalled();
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("não reenvia quando a Meta não confirma: pode ter aceitado", async () => {
    meta.sendBroadcastTemplate.mockRejectedValue(new Error("A Meta não confirmou o resultado do envio."));
    await scanAndSendClinicorpReminders(AGORA);
    expect(finishReminder).toHaveBeenCalledWith(expect.anything(), "unknown", expect.anything());
    expect(db.message.create).not.toHaveBeenCalled();
  });

  it("paciente sem nome no Clinicorp não recebe template com o nome em branco", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ patientName: "Paciente sem nome" })], skipped: 0 });
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(blockReminder).toHaveBeenCalled();
  });
});

describe("pelo Evolution", () => {
  beforeEach(() => provider("evolution"));

  it("primeiro contato nunca sai, e o disparo fica pendente", async () => {
    const result = await scanAndSendClinicorpReminders(AGORA);
    expect(result).toMatchObject({ sent: 0, firstContactSkipped: 1 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    // Não fecha: se a pessoa escrever antes da consulta, o lembrete ainda sai.
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("quem já conversou recebe o texto do lembrete, na conversa que já existe", async () => {
    db.lead.findFirst.mockResolvedValue({
      phone: "5514991406457",
      conversation: { id: "conversa-1", lastInboundAt: new Date("2026-09-01T12:00:00Z"), followUpReason: null, variables: null },
    });
    await scanAndSendClinicorpReminders(AGORA);
    const [instance, phone, text] = evolution.sendMessage.mock.calls[0];
    expect([instance, phone]).toEqual(["inst-1", "5514991406457"]);
    expect(text).toMatch(/^Oi Maria Souza! Sua consulta é .* às 08:00\.$/);
    expect(db.message.create).toHaveBeenCalledWith({ data: expect.objectContaining({ conversationId: "conversa-1", role: "assistant" }) });
    expect(upserts()[0]).toMatchObject({ create: { reminderSentAt: AGORA } });
  });
});

describe("regras de envio", () => {
  it.each(["meta", "evolution"] as const)("consulta para hoje não recebe confirmação da véspera por %s", async (kind) => {
    provider(kind);
    db.lead.findFirst.mockResolvedValue({ phone: "5514991406457", conversation: { id: "c", lastInboundAt: AGORA, whatsappProvider: kind } });
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-09-28T18:00:00Z") })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(db.message.create).not.toHaveBeenCalled();
    expect(upserts()[0]).toMatchObject({ create: { remindersSent: [UM_DIA], reminderSentAt: null } });
  });

  it("remarcação do Clinicorp para hoje dispensa a véspera e limpa a indicação do envio antigo", async () => {
    db.clinicorpReminder.findMany.mockResolvedValue([{
      clinicorpAppointmentId: consulta().id, startsAt: consulta().startsAt, remindersSent: [UM_DIA], reminderSentAt: AGORA,
    }]);
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-09-28T18:00:00Z") })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(upserts()[0]).toMatchObject({ update: { remindersSent: { set: [UM_DIA] }, reminderSentAt: null } });
  });

  it.each(["2026-09-28T18:00:00Z", "2026-09-30T18:00:00Z"])("envio manual não usa modelo da véspera fora do dia previsto: %s", async (startsAt) => {
    const result = await sendClinicorpConfirmation(CONTA, consulta({ startsAt: new Date(startsAt) }), parseScheduleConfig(config),
      { now: AGORA, operation: "send", userId: "u" });
    expect(result).toMatchObject({ sent: false, reason: "outside_window" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("envio manual pode antecipar a hora na própria véspera", async () => {
    config.reminders = [{ minutesBefore: UM_DIA, sendTime: "16:00", template: "É amanhã." }];
    const businessIds = ["clinica-da-filial"];
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA, operation: "send", userId: "u", businessIds }))
      .toMatchObject({ sent: true });
    expect(db.tenantAction.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: CONTA }) }));
    expect(db.agent.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: CONTA }) }));
    expect(clinicorp.listClinicorpAgendas).toHaveBeenCalledExactlyOnceWith(CONTA, expect.any(String), expect.any(String), "America/Sao_Paulo", businessIds, { fresh: true });
    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
  });

  it("permite registrar a confirmação já feita pela equipe no próprio dia sem enviar mensagem", async () => {
    const result = await sendClinicorpConfirmation(CONTA, consulta({ startsAt: new Date("2026-09-28T18:00:00Z") }), parseScheduleConfig(config),
      { now: AGORA, operation: "manual", userId: "u" });
    expect(result).toMatchObject({ sent: false, reason: "manual" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("mantém o lembrete de duas horas no próprio dia, fechando o da véspera sem enviar", async () => {
    config.reminders = [{ minutesBefore: UM_DIA, template: "É amanhã." }, { minutesBefore: 120, template: "Hoje às {{hora}}." }];
    provider("evolution");
    db.lead.findFirst.mockResolvedValue({ phone: "5514991406457", conversation: { id: "c", lastInboundAt: AGORA, whatsappProvider: "evolution" } });
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-09-28T14:00:00Z") })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 1 });
    expect(evolution.sendMessage).toHaveBeenCalledWith("inst-1", "5514991406457", "Hoje às 11:00.");
    expect(upserts()[0]).toMatchObject({ create: { remindersSent: [UM_DIA, 120], reminderSentAt: AGORA } });
  });

  it("pula a consulta que o próprio fechai espelhou no Clinicorp", async () => {
    db.appointment.findMany.mockResolvedValue([{ clinicorpAppointmentId: "4791226171916288" }]);
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("não repete o que já saiu, mas volta a lembrar se a consulta foi remarcada lá", async () => {
    db.clinicorpReminder.findMany.mockResolvedValue([
      { clinicorpAppointmentId: "4791226171916288", startsAt: consulta().startsAt, remindersSent: [UM_DIA] },
    ]);
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();

    db.clinicorpReminder.findMany.mockResolvedValue([
      { clinicorpAppointmentId: "4791226171916288", startsAt: new Date("2026-09-25T11:00:00Z"), remindersSent: [UM_DIA] },
    ]);
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
    expect(upserts().at(-1)).toMatchObject({ update: { startsAt: consulta().startsAt, remindersSent: { set: [UM_DIA] } } });
  });

  it("ainda não venceu: não manda", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-09-30T11:00:00Z") })], skipped: 0 });
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it.each([
    ["número bloqueado", () => blocklist.isPhoneBlocked.mockResolvedValue(true)],
    ["sem telefone", () => clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ phone: null })], skipped: 0 })],
    ["pediu para parar", () => db.lead.findFirst.mockResolvedValue({ phone: "5514991406457", conversation: { id: "c", lastInboundAt: null, followUpReason: "stop", variables: null } })],
  ])("%s: fecha sem enviar", async (_, arrange) => {
    arrange();
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(blockReminder).toHaveBeenCalled();
  });

  it("lembrete desligado, WhatsApp desconectado ou Clinicorp fora: nada sai", async () => {
    config.reminderEnabled = false;
    await scanAndSendClinicorpReminders(AGORA);
    config.reminderEnabled = true;
    db.whatsappInstance.findMany.mockResolvedValue([{ status: "disconnected", provider: "meta", externalId: "inst-1" }]);
    await scanAndSendClinicorpReminders(AGORA);
    provider("meta");
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "error", error: "fora" });
    await scanAndSendClinicorpReminders(AGORA);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });
});

describe("com as duas conexões (QR e Meta) de pé", () => {
  const QR = { provider: "evolution", externalId: "inst-qr", status: "connected" };
  const META = { provider: "meta", externalId: "phone-meta", status: "connected" };
  const contato = (over: Record<string, unknown> = {}) => ({
    phone: "5514991406457",
    conversation: {
      id: "conversa-1", lastInboundAt: new Date("2026-09-01T12:00:00Z"),
      followUpReason: null, variables: null, whatsappProvider: "evolution", ...over,
    },
  });

  beforeEach(() => db.whatsappInstance.findMany.mockResolvedValue([QR, META]));

  it("quem já conversou pelo QR recebe o texto pelo QR — o número que ele conhece", async () => {
    db.lead.findFirst.mockResolvedValue(contato());

    await scanAndSendClinicorpReminders(AGORA);

    expect(evolution.sendMessage.mock.calls[0].slice(0, 2)).toEqual(["inst-qr", "5514991406457"]);
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("conversa antiga, sem canal registrado, também segue pelo QR", async () => {
    db.lead.findFirst.mockResolvedValue(contato({ whatsappProvider: null }));

    await scanAndSendClinicorpReminders(AGORA);

    expect(evolution.sendMessage).toHaveBeenCalledOnce();
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("quem nunca conversou recebe o template pela Meta — nunca primeiro contato pelo QR", async () => {
    await scanAndSendClinicorpReminders(AGORA);

    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("quem fala pela Meta recebe pela Meta, mesmo com o QR de pé", async () => {
    db.lead.findFirst.mockResolvedValue(contato({ whatsappProvider: "meta" }));

    await scanAndSendClinicorpReminders(AGORA);

    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("quem fala pela Meta, sem template escolhido: fica pendente e NÃO cai no QR", async () => {
    delete config.metaReminderTemplate;
    db.lead.findFirst.mockResolvedValue(contato({ whatsappProvider: "meta" }));

    const result = await scanAndSendClinicorpReminders(AGORA);

    expect(result).toMatchObject({ sent: 0, firstContactSkipped: 1 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("Meta parada: o paciente novo espera (o QR não faz primeiro contato)", async () => {
    db.whatsappInstance.findMany.mockResolvedValue([QR, { ...META, status: "disconnected" }]);

    const result = await scanAndSendClinicorpReminders(AGORA);

    expect(result).toMatchObject({ sent: 0, firstContactSkipped: 1 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("QR parado: o paciente novo continua recebendo pela Meta", async () => {
    db.whatsappInstance.findMany.mockResolvedValue([{ ...QR, status: "disconnected" }, META]);

    await scanAndSendClinicorpReminders(AGORA);

    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
  });

  it("a conversa criada pelo template nasce da Meta: a resposta manual não sai pelo QR", async () => {
    db.whatsappInstance.findMany.mockResolvedValue([QR, { ...META, id: "meta-principal" }]);
    await scanAndSendClinicorpReminders(AGORA);

    expect(db.conversation.update).toHaveBeenCalledWith({
      where: { id: "conversa-nova", tenantId: CONTA, whatsappProvider: null },
      data: { whatsappProvider: "meta", whatsappInstanceId: "meta-principal" },
    });
  });

  it("conversa do QR em que o paciente nunca respondeu recebe o template pela Meta", async () => {
    // Só disparos ou mensagens recuperadas: o QR não firmou canal. A conversa
    // continua do QR; o QR não faz primeiro contato.
    db.lead.findFirst.mockResolvedValue(contato({ lastInboundAt: null }));

    const result = await scanAndSendClinicorpReminders(AGORA);

    expect(result).toMatchObject({ sent: 1, firstContactSkipped: 0 });
    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(db.conversation.update).not.toHaveBeenCalled();
  });

  it("conversa do QR sem resposta e Meta parada: fica sem canal, nunca primeiro contato pelo QR", async () => {
    db.whatsappInstance.findMany.mockResolvedValue([QR, { ...META, status: "disconnected" }]);
    db.lead.findFirst.mockResolvedValue(contato({ lastInboundAt: null }));

    const result = await scanAndSendClinicorpReminders(AGORA);

    expect(result).toMatchObject({ sent: 0, firstContactSkipped: 1 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("quem já respondeu pelo QR, com o QR parado, não migra para a Meta", async () => {
    db.whatsappInstance.findMany.mockResolvedValue([{ ...QR, status: "disconnected" }, META]);
    db.lead.findFirst.mockResolvedValue(contato());

    const result = await scanAndSendClinicorpReminders(AGORA);

    expect(result).toMatchObject({ sent: 0, firstContactSkipped: 1 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
});


describe("QR autorizado para avaliações externas", () => {
  beforeEach(() => {
    provider("evolution");
    config.clinicorpQrEnabled = true;
    config.clinicorpQrRiskAcceptance = createQrRiskAcceptance("Responsável de teste", "user-test");
    config.clinicorpReminderCategoryIds = ["1"];
    config.reminderAudience = "selected_types";
    config.reminderTypes = ["Avaliação"];
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ categoryId: "1" })], skipped: 0 });
  });
  it("envia pelo QR sem conversa anterior e cria contexto para a resposta", async () => {
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 1 });
    expect(evolution.sendMessage).toHaveBeenCalledOnce();
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(conversations.getOrCreateConversation).toHaveBeenCalledWith(CONTA, "5514991406457", "Maria Souza");
  });
  it("não envia somente por descrição quando o marcador autorizado não está presente", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ category: "Avaliação" })] });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });
  it("não envia a categoria de mesmo nome com outro id", async () => {
    config.clinicorpReminderCategoryIds = ["99"];
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });
  it("contato que usa Meta não é transferido para QR mesmo com autorização", async () => {
    db.lead.findFirst.mockResolvedValue({ phone: "5514991406457", conversation: { id: "c", lastInboundAt: null, whatsappProvider: "meta" } });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });
  it("exclui testes mesmo que o telefone bata com o da agenda", async () => {
    db.lead.findFirst.mockResolvedValue({ phone: "5514991406457", isTest: true });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(evolution.sendMessage).not.toHaveBeenCalled();
  });
});


describe("conferência imediatamente antes do envio", () => {
  const campaignLink = {
    tenantId: CONTA, leadId: "lead-campanha", assignedAt: new Date("2026-09-27"),
    campaign: { id: "campanha", startsAt: new Date("2026-09-27"), endsAt: new Date("2026-09-30"), rules: { reminders: "off" } },
  };

  it("respeita a campanha ligada ao cadastro com a outra variante do telefone", async () => {
    db.lead.findFirst.mockResolvedValue({ id: "cadastro-sem-campanha", phone: "5514991406457", conversation: { id: "c", whatsappProvider: "meta" } });
    db.campaignLead.findMany.mockImplementation(async ({ where }) => {
      const phone = "551491406457"; // cadastro vinculado à campanha, sem o nono dígito
      return where.lead?.phone.in.includes(phone) ? [campaignLink] : [];
    });
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA }))
      .toEqual({ sent: false, reason: "campaign" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("adia a confirmação se a campanha desligar os lembretes depois do claim", async () => {
    db.campaignLead.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([campaignLink]);
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA }))
      .toEqual({ sent: false, reason: "campaign" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
    expect(finishReminder).toHaveBeenCalledWith(expect.anything(), "blocked", expect.anything());
  });

  it("não envia se a consulta foi cancelada depois da primeira leitura", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ canceled: true })] });
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA })).toMatchObject({ reason: "changed", sent: false });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
  it("não confirma o horário antigo após remarcação", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-09-29T14:00:00Z") })] });
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA })).toMatchObject({ reason: "changed" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
  it("respeita lembrete desligado enquanto o envio estava na fila", async () => {
    const original = parseScheduleConfig(config);
    config.reminderEnabled = false;
    expect(await sendClinicorpConfirmation(CONTA, consulta(), original, { now: AGORA })).toMatchObject({ reason: "changed" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
});

describe("campanha que pausa os lembretes de todos (evento)", () => {
  // Evento de 28/09 00:00 a 29/09 23:59:59 (Brasília). AGORA = 28/09 09:00.
  const evento = {
    id: "evento", tenantId: CONTA, name: "Plantão de Implantes",
    startsAt: new Date("2026-09-28T03:00:00Z"), endsAt: new Date("2026-09-30T02:59:59Z"),
    rules: { reminders: "off", pauseAllReminders: true },
  };
  beforeEach(() => db.campaign.findMany.mockResolvedValue([evento]));
  afterEach(() => db.campaign.findMany.mockImplementation(async (): Promise<unknown[]> => []));

  it("paciente marcado direto no Clinicorp, que nem é lead, não recebe", async () => {
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(evolution.sendMessage).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
    // Durante a pausa a conta nem consulta a agenda do Clinicorp.
    expect(clinicorp.listClinicorpAgenda).not.toHaveBeenCalled();
  });

  it("consulta remarcada lá durante o evento também não recebe", async () => {
    // Remarcada para amanhã: o "1 dia antes" já venceu, e sem a pausa sairia na hora.
    db.clinicorpReminder.findMany.mockResolvedValue([
      { clinicorpAppointmentId: consulta().id, startsAt: new Date("2026-09-29T14:00:00Z"), remindersSent: [UM_DIA] },
    ]);
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA }))
      .toEqual({ sent: false, reason: "paused" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("o que venceu durante o evento não sai depois que ele acaba", async () => {
    // Campanha que termina às 23:59:00 e varredura às 23:59:30 de 29/09: a pausa
    // acabou, mas o "1 dia antes" da consulta de 30/09 (vencido dia 29, dentro
    // dela) ainda está no prazo até a meia-noite. Não pode escapar.
    db.campaign.findMany.mockResolvedValue([{ ...evento, endsAt: new Date("2026-09-30T02:59:00Z") }]);
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-09-30T11:00:00Z") })] });
    expect(await scanAndSendClinicorpReminders(new Date("2026-09-30T02:59:30Z"))).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    // Barrado antes de reservar o envio: nada fica "bloqueado" na fila.
    expect(finishReminder).not.toHaveBeenCalled();
  });

  it("no dia seguinte volta ao normal", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ startsAt: new Date("2026-10-02T11:00:00Z") })] });
    expect(await scanAndSendClinicorpReminders(new Date("2026-10-01T12:00:00Z"))).toMatchObject({ sent: 1 });
    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
  });

  it("o envio manual da equipe passa", async () => {
    config.reminders = [{ minutesBefore: UM_DIA, sendTime: "16:00", template: "É amanhã." }];
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA, operation: "send", userId: "u" }))
      .toMatchObject({ sent: true });
    expect(meta.sendBroadcastTemplate).toHaveBeenCalledOnce();
  });

  it("se a pausa for ligada depois do claim, bloqueia antes de enviar", async () => {
    db.campaign.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([evento]);
    expect(await sendClinicorpConfirmation(CONTA, consulta(), parseScheduleConfig(config), { now: AGORA }))
      .toEqual({ sent: false, reason: "paused" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(finishReminder).toHaveBeenCalledWith(expect.anything(), "blocked", expect.objectContaining({ reason: expect.stringContaining("pausados") }));
  });

  it("sem conseguir ler as pausas, a conta espera a próxima volta", async () => {
    db.campaign.findMany.mockRejectedValue(new Error("db fora"));
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });
});

describe("quem remarcou, desmarcou ou faltou não recebe confirmação", () => {
  it("não envia para a consulta com a etiqueta remarcou e registra o motivo", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ tags: ["Remarcou"] })], skipped: 0 });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 0, scanned: 1 });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(blockReminder).toHaveBeenCalledWith(expect.objectContaining({ sourceKey: `clinicorp:${consulta().id}` }), expect.stringContaining("remarcou"));
  });

  it("não envia para quem desmarcou nem para quem está com status Faltou", async () => {
    for (const item of [consulta({ tags: ["Desmarcou"] }), consulta({ statusType: "MISSED" })]) {
      expect(await sendClinicorpConfirmation(CONTA, item, parseScheduleConfig(config), { now: AGORA })).toMatchObject({ sent: false, reason: "patient" });
    }
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(vi.mocked(blockReminder).mock.calls.map(([, reason]) => reason)).toEqual([
      expect.stringContaining("desmarcou"), expect.stringContaining("Faltou"),
    ]);
  });

  it("não envia se a etiqueta foi posta depois que a confirmação foi agendada", async () => {
    // A varredura leu a consulta sem etiqueta; a releitura antes do envio já tem.
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ tags: ["Desmarcou"] })], skipped: 0 });
    expect(await sendClinicorpConfirmation(CONTA, consulta({ tags: [] }), parseScheduleConfig(config), { now: AGORA }))
      .toMatchObject({ sent: false, reason: "patient", detail: expect.stringContaining("desmarcou") });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
    expect(finishReminder).toHaveBeenCalledWith(expect.anything(), "blocked", { reason: expect.stringContaining("Desmarcou") });
    expect(db.clinicorpReminder.upsert).not.toHaveBeenCalled();
  });

  it("espera quando não deu para conferir o status da consulta", async () => {
    expect(await sendClinicorpConfirmation(CONTA, consulta({ statusUnchecked: true }), parseScheduleConfig(config), { now: AGORA }))
      .toMatchObject({ sent: false, reason: "patient" });
    expect(meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("outras etiquetas não impedem a confirmação", async () => {
    clinicorp.listClinicorpAgenda.mockResolvedValue({ status: "ok", items: [consulta({ tags: ["Inicio tratamento-Contrat"] })], skipped: 0 });
    expect(await scanAndSendClinicorpReminders(AGORA)).toMatchObject({ sent: 1 });
  });

  it("registrar que a equipe já tratou continua possível", async () => {
    expect(await sendClinicorpConfirmation(CONTA, consulta({ tags: ["remarcou"] }), parseScheduleConfig(config), { now: AGORA, operation: "manual", userId: "u1" }))
      .toEqual({ sent: false, reason: "manual" });
  });
});
