import { beforeEach, describe, expect, it, vi } from "vitest";

/** Resposta manual (Conversas/Contatos/CRM) a um contato do Direct: sai pelo Instagram, nunca pelo WhatsApp. */

const db = vi.hoisted(() => ({
  whatsappInstance: { findMany: vi.fn() },
  conversation: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  message: { create: vi.fn() },
  auditLog: { create: vi.fn() },
  tenant: { findUnique: vi.fn(async () => ({ evolutionWhatsappEnabled: true })) },
}));
const wa = vi.hoisted(() => ({
  name: "evolution",
  isConfigured: vi.fn(() => true),
  sendMessage: vi.fn(async () => "key"),
  sendAudio: vi.fn(async () => "key"),
}));
const ig = vi.hoisted(() => ({ sendInstagramReply: vi.fn() }));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/whatsapp/qr-limit", () => ({ reserveQrSend: vi.fn(async () => undefined), QrSendBlocked: class QrSendBlocked extends Error {} }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: (v: string) => v }));
vi.mock("@/modules/voice/storage", () => ({ storeVoiceMessage: vi.fn(async () => null) }));
vi.mock("@/modules/whatsapp", () => ({ getWhatsAppProvider: () => wa }));
vi.mock("@/modules/instagram/send", () => ({ sendInstagramReply: ig.sendInstagramReply }));
vi.mock("@/modules/whatsapp/contact-suppression", () => ({ isContactSuppressed: vi.fn(async () => false), SuppressedContactError: class SuppressedContactError extends Error {} }));

import { sendManualReply } from "@/modules/crm/conversation";

const WINDOW_ERROR = "Passaram mais de 24 horas desde a última mensagem do contato — o Instagram não permite responder agora.";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.conversation.update.mockResolvedValue({});
  db.conversation.updateMany.mockResolvedValue({ count: 0 });
  db.whatsappInstance.findMany.mockResolvedValue([{ provider: "evolution", status: "connected", externalId: "inst" }]);
  db.conversation.findFirst.mockResolvedValue({ id: "c-1", isTest: false, whatsappProvider: null, lead: { phone: "ig:99001122" } });
  ig.sendInstagramReply.mockResolvedValue({ ok: true, messageId: "out-1", message: { id: "m-1", createdAt: new Date() } });
});

describe("sendManualReply com contato do Instagram", () => {
  it("envia por sendInstagramReply com o autor, pausa o agente e não toca no WhatsApp", async () => {
    const result = await sendManualReply("t-1", "c-1", " Olá! ", { actorUserId: "u-1", author: { userId: "u-1", support: false } });

    expect(result).toEqual({ ok: true });
    expect(ig.sendInstagramReply).toHaveBeenCalledWith({ tenantId: "t-1", conversationId: "c-1", text: "Olá!", author: { userId: "u-1", support: false } });
    expect(wa.sendMessage).not.toHaveBeenCalled();
    // sendInstagramReply já grava a mensagem: nada duplicado aqui.
    expect(db.message.create).not.toHaveBeenCalled();
    expect(db.conversation.update).toHaveBeenCalledWith({
      where: { tenantId: "t-1", id: "c-1" }, data: { needsHuman: false, agentPaused: true, closedAt: null },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ meta: expect.objectContaining({ channel: "instagram" }) }) });
  });

  it("o recorte de unidade vale também para o Instagram", async () => {
    await sendManualReply("t-1", "c-1", "Olá!", { contactScope: { ids: ["u-2"], primaryId: "u-1" } });
    expect(db.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "t-1", OR: expect.any(Array) }),
    }));
  });

  it("fora da janela devolve o erro de janela e não pausa o agente", async () => {
    ig.sendInstagramReply.mockResolvedValue({ ok: false, code: "window", error: WINDOW_ERROR });
    expect(await sendManualReply("t-1", "c-1", "Olá!")).toEqual({ ok: false, error: WINDOW_ERROR });
    expect(db.conversation.update).not.toHaveBeenCalled();
  });

  it("áudio não existe no Instagram", async () => {
    const result = await sendManualReply("t-1", "c-1", "Olá!", { audio: { buffer: Buffer.from("x"), mime: "audio/ogg" } });
    expect(result.ok).toBe(false);
    expect(ig.sendInstagramReply).not.toHaveBeenCalled();
    expect(wa.sendAudio).not.toHaveBeenCalled();
  });

  it("contato de WhatsApp continua saindo pelo WhatsApp", async () => {
    db.conversation.findFirst.mockResolvedValue({ id: "c-1", isTest: false, whatsappProvider: "evolution", lead: { phone: "5514991406457" } });
    db.message.create.mockResolvedValue({ id: "m-1" });
    await sendManualReply("t-1", "c-1", "Olá!");
    expect(wa.sendMessage).toHaveBeenCalledWith("inst", "5514991406457", "Olá!");
    expect(ig.sendInstagramReply).not.toHaveBeenCalled();
  });
});
