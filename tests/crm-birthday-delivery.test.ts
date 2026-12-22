import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {
    lead: { findMany: vi.fn() },
    whatsappBlockedNumber: { findUnique: vi.fn() },
    whatsappInstance: { findFirst: vi.fn() },
  },
  evolution: { isConfigured: () => true, getConnectedPhone: vi.fn(), sendMessage: vi.fn() },
  meta: { listBroadcastTemplates: vi.fn(), sendBroadcastTemplate: vi.fn() },
  getBroadcastConnection: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mocks.db }));
vi.mock("@/modules/broadcasts/connection", () => ({ getBroadcastConnection: mocks.getBroadcastConnection }));
vi.mock("@/modules/broadcasts/simulation", () => ({ isBroadcastSimulation: () => false }));
vi.mock("@/modules/whatsapp/meta-config", () => ({
  WHATSAPP_PROVIDER_SELECT: {},
  getWhatsAppProviderForInstance: () => mocks.evolution,
}));

import { birthdayPhoneVariants, loadBirthdayContact, prepareBirthdayDelivery, type BirthdayContact } from "@/modules/crm/birthday-delivery";
import { birthdayReminderConfigSchema, parseBirthdayReminderConfig } from "@/modules/crm/birthday-config";

const tenantId = "conta";
const phone = "5511987654321";
const receiver = "551134567890";
const contact: BirthdayContact = { leadId: "lead", phone, name: "Ana", conversation: null, hasWhatsappHistory: false };
const qrContact: BirthdayContact = {
  ...contact,
  hasWhatsappHistory: true,
  conversation: {
    id: "conversa", agentId: "agente", followUpReason: null, lastInboundAt: null, whatsappInboundAt: new Date(),
    whatsappInstanceId: "filial-qr", whatsappProvider: "evolution",
    whatsappInbound: { provider: "evolution", externalId: "inst-filial", receiver, sender: phone },
  },
};
const template = {
  id: "modelo", name: "parabens", language: "pt_BR", body: "Parabéns, {{1}}!", header: "", footer: "", parameterCount: 1,
};
const config = parseBirthdayReminderConfig({ enabled: true, text: "Feliz aniversário, {{nome}}!", metaTemplate: template, metaConsentConfirmed: true });

beforeEach(() => vi.resetAllMocks());

describe("Canal do lembrete de aniversário", () => {
  it("preserva dia, hora e variável de nome para configurações anteriores", () => {
    expect(config).toMatchObject({ enabled: true, dayOffset: 0, sendTime: "09:00", discount: "", metaParameters: ["nome"] });
  });

  it("exige que o modelo aprovado inclua o desconto configurado", () => {
    expect(birthdayReminderConfigSchema.safeParse({ ...config, discount: "10% na limpeza" }).success).toBe(false);
    const fixedOffer = { ...template, body: "Parabéns, {{1}}! Ganhe 10% na limpeza." };
    expect(birthdayReminderConfigSchema.safeParse({ ...config, discount: "10% na limpeza", metaTemplate: fixedOffer }).success).toBe(true);
  });

  it("envia pela Meta o desconto escolhido na posição correspondente do modelo", async () => {
    const model = { ...template, body: "{{1}} para você, {{2}}!", parameterCount: 2 };
    const offer = "10% de desconto na limpeza";
    const settings = birthdayReminderConfigSchema.parse({ ...config, metaTemplate: model, discount: offer, metaParameters: ["desconto", "nome"] });
    mocks.db.whatsappInstance.findFirst.mockResolvedValue({ id: "meta-principal", metaPhoneNumberId: "meta-1" });
    mocks.getBroadcastConnection.mockResolvedValue({ instanceId: "meta-principal", phoneNumberId: "meta-1", provider: mocks.meta });
    mocks.meta.listBroadcastTemplates.mockResolvedValue([model]);
    mocks.meta.sendBroadcastTemplate.mockResolvedValue("wamid-desconto");

    const delivery = await prepareBirthdayDelivery(tenantId, contact, settings, new Map());
    expect(delivery?.content).toBe("10% de desconto na limpeza para você, Ana!");
    expect(await delivery?.send()).toBe("wamid-desconto");
    expect(mocks.meta.sendBroadcastTemplate).toHaveBeenCalledExactlyOnceWith(phone, model, [offer, "Ana"]);
  });

  it("acrescenta a oferta ao QR ou preenche o local definido no texto", async () => {
    mocks.db.whatsappInstance.findFirst.mockResolvedValue({ id: "filial-qr" });
    mocks.evolution.getConnectedPhone.mockResolvedValue(receiver);
    const settings = { ...config, metaTemplate: null, metaParameters: [], discount: "10% na limpeza" };
    const appended = await prepareBirthdayDelivery(tenantId, qrContact, settings, new Map());
    expect(appended?.content).toBe("Feliz aniversário, Ana!\n\n10% na limpeza");
    const formatted = await prepareBirthdayDelivery(tenantId, qrContact, { ...settings, text: "Parabéns, {{nome}}! Seu presente: {{desconto}}." }, new Map());
    expect(formatted?.content).toBe("Parabéns, Ana! Seu presente: 10% na limpeza.");
  });

  it("não confunde um telefone fixo com um celular com nono dígito", () => {
    expect(birthdayPhoneVariants("5511923456789")).toEqual(["5511923456789"]);
    expect(birthdayPhoneVariants("551123456789")).toEqual(["551123456789"]);
  });

  it("envia por QR no aparelho em que o contato escreveu, mesmo com a Meta habilitada", async () => {
    mocks.db.whatsappInstance.findFirst.mockResolvedValue({ id: "filial-qr" });
    mocks.evolution.getConnectedPhone.mockResolvedValue(receiver);
    mocks.evolution.sendMessage.mockResolvedValue("qr-key");

    const delivery = await prepareBirthdayDelivery(tenantId, qrContact, config, new Map());
    expect(delivery).toMatchObject({ provider: "evolution", instanceId: "filial-qr", conversationId: "conversa" });
    expect(await delivery?.send()).toBe("qr-key");
    expect(mocks.db.whatsappInstance.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId, id: "filial-qr", externalId: "inst-filial" }),
    }));
    expect(mocks.evolution.sendMessage).toHaveBeenCalledExactlyOnceWith("inst-filial", phone, "Feliz aniversário, Ana!");
    expect(mocks.getBroadcastConnection).not.toHaveBeenCalled();
  });

  it("aguarda o aparelho original se o QR foi pareado com outro número", async () => {
    mocks.db.whatsappInstance.findFirst.mockResolvedValue({ id: "filial-qr" });
    mocks.evolution.getConnectedPhone.mockResolvedValue("551145678901");

    expect(await prepareBirthdayDelivery(tenantId, qrContact, config, new Map())).toBeNull();
    expect(mocks.getBroadcastConnection).not.toHaveBeenCalled();
    expect(mocks.evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("rejeita QR legado sem entrada comprovada e mantém o canal", async () => {
    const legacy = { ...qrContact, conversation: { ...qrContact.conversation!, whatsappInboundAt: null, whatsappInbound: null } };

    expect(await prepareBirthdayDelivery(tenantId, legacy, config, new Map())).toBeNull();
    expect(mocks.getBroadcastConnection).not.toHaveBeenCalled();
  });

  it("não trata uma conversa antiga sem canal conhecido como primeiro contato", async () => {
    mocks.db.whatsappBlockedNumber.findUnique.mockResolvedValue(null);
    mocks.db.lead.findMany.mockResolvedValue([{
      id: "lead", phone, name: "Ana", originChannel: null,
      conversation: { id: "conversa", lastInboundAt: new Date() },
    }]);

    const legacy = await loadBirthdayContact(tenantId, { id: "lead", phone });
    expect(legacy).toMatchObject({ hasWhatsappHistory: true });
    expect(await prepareBirthdayDelivery(tenantId, legacy!, config, new Map())).toBeNull();
    expect(mocks.getBroadcastConnection).not.toHaveBeenCalled();
  });

  it("usa apenas o modelo aprovado do número principal para primeiro contato", async () => {
    mocks.db.whatsappInstance.findFirst.mockResolvedValue({ id: "meta-principal", metaPhoneNumberId: "meta-1" });
    mocks.getBroadcastConnection.mockResolvedValue({ instanceId: "meta-principal", phoneNumberId: "meta-1", provider: mocks.meta });
    mocks.meta.listBroadcastTemplates.mockResolvedValue([template]);
    mocks.meta.sendBroadcastTemplate.mockResolvedValue("wamid-1");

    expect(await prepareBirthdayDelivery(tenantId, contact, { ...config, metaConsentConfirmed: false }, new Map())).toBeNull();
    expect(mocks.db.whatsappInstance.findFirst).not.toHaveBeenCalled();
    const cache = new Map();
    const delivery = await prepareBirthdayDelivery(tenantId, contact, config, cache);
    expect(delivery).toMatchObject({ provider: "meta", externalId: "meta-1", content: "Parabéns, Ana!" });
    expect(await delivery?.send()).toBe("wamid-1");
    await prepareBirthdayDelivery(tenantId, contact, config, cache);
    expect(mocks.db.whatsappInstance.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId, provider: "meta", OR: [{ unit: { tenantId, isPrimary: true, active: true } }, { unitId: null }] }),
    }));
    expect(mocks.meta.listBroadcastTemplates).toHaveBeenCalledTimes(1);
    expect(mocks.meta.sendBroadcastTemplate).toHaveBeenCalledExactlyOnceWith(phone, template, ["Ana"]);
    expect(mocks.evolution.sendMessage).not.toHaveBeenCalled();
  });

  it("não troca o Phone Number ID de uma conversa da Meta e não usa modelo alterado", async () => {
    const metaContact: BirthdayContact = {
      ...qrContact,
      conversation: {
        ...qrContact.conversation!, whatsappProvider: "meta", whatsappInstanceId: "meta-filial",
        whatsappInbound: { provider: "meta", externalId: "meta-2", receiver: "meta-2", sender: phone },
      },
    };
    mocks.db.whatsappInstance.findFirst.mockResolvedValue({ id: "meta-filial", metaPhoneNumberId: "meta-2" });
    mocks.getBroadcastConnection.mockResolvedValue({ instanceId: "meta-filial", phoneNumberId: "meta-2", provider: mocks.meta });
    mocks.meta.listBroadcastTemplates.mockResolvedValue([{ ...template, body: "Mensagem alterada" }]);

    expect(await prepareBirthdayDelivery(tenantId, metaContact, config, new Map())).toBeNull();
    expect(mocks.getBroadcastConnection).toHaveBeenCalledExactlyOnceWith(tenantId, "meta-2");
    expect(mocks.meta.sendBroadcastTemplate).not.toHaveBeenCalled();
  });

  it("respeita o pedido de parar que veio pela outra grafia do telefone", async () => {
    mocks.db.whatsappBlockedNumber.findUnique.mockResolvedValue(null);
    mocks.db.lead.findMany.mockResolvedValue([
      { id: "lead", phone, conversation: null },
      { id: "alias", phone: "551187654321", conversation: { followUpReason: "stop" } },
    ]);

    expect(await loadBirthdayContact(tenantId, { id: "lead", phone })).toBeNull();
    expect(mocks.db.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId, isTest: false, phone: { in: [phone, "551187654321"] } }),
    }));
    expect(mocks.getBroadcastConnection).not.toHaveBeenCalled();
  });

  it("respeita o opt-out salvo na ficha da outra grafia do telefone", async () => {
    mocks.db.whatsappBlockedNumber.findUnique.mockResolvedValue(null);
    mocks.db.lead.findMany.mockResolvedValue([
      { id: "lead", phone, conversation: null },
      { id: "alias", phone: "551187654321", optOutAt: new Date(), conversation: null },
    ]);

    expect(await loadBirthdayContact(tenantId, { id: "lead", phone })).toBeNull();
  });
});
