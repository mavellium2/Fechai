import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Do webhook do Direct até a resposta: contato `ig:`, conversa, idempotência
 * por `mid`, eco, agente desligado, janela de 24 h, anexos e token recusado.
 */

const db = vi.hoisted(() => ({
  instagramConnection: { findFirst: vi.fn(), updateMany: vi.fn() },
  message: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  conversation: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
}));
const m = vi.hoisted(() => ({
  sendInstagramText: vi.fn(),
  getUserProfile: vi.fn(),
  getOrCreateConversation: vi.fn(),
  appendMessage: vi.fn(),
  runAgentTurn: vi.fn(),
  resolveAgent: vi.fn(),
  rateLimit: vi.fn(async () => ({ allowed: true })),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/crypto", () => ({ decryptSecret: (v: string) => (v === "bad" ? null : `dec:${v}`) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: m.rateLimit }));
vi.mock("@/modules/instagram/graph", () => ({ sendInstagramText: m.sendInstagramText, getUserProfile: m.getUserProfile }));
vi.mock("@/modules/agent-engine/conversation", () => ({
  getOrCreateConversation: m.getOrCreateConversation, appendMessage: m.appendMessage,
}));
vi.mock("@/modules/agent-engine/orchestrator", () => ({ runAgentTurn: m.runAgentTurn, resolveAgent: m.resolveAgent }));
vi.mock("@/modules/agent-engine/handoff-notice", () => ({
  closeHandoffNoticesTimed: vi.fn(async () => ({ closed: 0, since: null })), markHandoffFirstReply: vi.fn(async () => {}),
}));
vi.mock("@/modules/crm/automatic-stage", () => ({ moveLeadToStage: vi.fn(async () => {}) }));
vi.mock("@/modules/units/units", () => ({ unitAgentId: vi.fn(async () => null) }));

import { INSTAGRAM_TEXT_ONLY_NOTICE, parseInstagramMessaging, processIncomingInstagram } from "@/modules/instagram/process-incoming";
import { sendInstagramReply } from "@/modules/instagram/send";

const CONN = { id: "ig-1", tenantId: "t-1", unitId: null, agentReplies: true, accessTokenEncrypted: "tok" };
const event = (over = {}) => ({
  entryId: "1784", senderId: "99001122", recipientId: "1784", timestamp: 1, mid: "mid-1", text: "Oi", ...over,
});
const conv = (over = {}) => ({
  id: "c-1", agentId: null, agentPaused: false, isTest: false, assignedUserId: null, instagramConnectionId: "ig-1", ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.rateLimit.mockResolvedValue({ allowed: true });
  db.instagramConnection.findFirst.mockResolvedValue(CONN);
  db.instagramConnection.updateMany.mockResolvedValue({ count: 1 });
  db.message.findUnique.mockResolvedValue(null);
  db.message.findFirst.mockResolvedValue(null);
  db.message.create.mockResolvedValue({ id: "m" });
  db.message.updateMany.mockResolvedValue({ count: 1 });
  db.conversation.updateMany.mockResolvedValue({ count: 1 });
  db.conversation.update.mockResolvedValue({});
  m.getOrCreateConversation.mockResolvedValue({ lead: { id: "l-1", name: "Ana", isTest: false }, conversation: conv() });
  m.resolveAgent.mockResolvedValue({ id: "a-1", enabled: true });
  m.runAgentTurn.mockResolvedValue({ reply: "Olá, Ana!", toolsUsed: [], status: "ok", replyMessageId: "r-1" });
  m.sendInstagramText.mockResolvedValue({ ok: true, messageId: "out-1" });
  m.appendMessage.mockResolvedValue({ id: "u-1", createdAt: new Date() });
  db.conversation.findFirst.mockResolvedValue({
    lastInboundAt: new Date(), lead: { phone: "ig:99001122" },
    instagramConnection: { id: "ig-1", tenantId: "t-1", status: "connected", igUserId: "1784", accessTokenEncrypted: "tok" },
  });
});

describe("parseInstagramMessaging", () => {
  it("normaliza mensagem, eco e anexo; ignora o que não é mensagem", () => {
    const events = parseInstagramMessaging({
      id: "1784",
      messaging: [
        { sender: { id: "9" }, recipient: { id: "1784" }, timestamp: 5, message: { mid: "a", text: " oi " } },
        { sender: { id: "1784" }, recipient: { id: "9" }, timestamp: 6, message: { mid: "b", text: "x", is_echo: true } },
        { sender: { id: "9" }, recipient: { id: "1784" }, message: { mid: "c", attachments: [{ type: "image", payload: { url: "u" } }] } },
        { sender: { id: "9" }, recipient: { id: "1784" }, read: { mid: "d" } },
      ],
    });
    expect(events.map((e) => e.mid)).toEqual(["a", "b", "c"]);
    expect(events[0]).toMatchObject({ entryId: "1784", senderId: "9", text: "oi" });
    expect(events[1].isEcho).toBe(true);
    expect(events[2].attachments).toEqual([{ type: "image", url: "u" }]);
    expect(parseInstagramMessaging(null)).toEqual([]);
  });
});

describe("processIncomingInstagram", () => {
  it("evento válido cria contato ig:, liga a conexão e responde pelo Instagram", async () => {
    m.getOrCreateConversation.mockResolvedValue({
      lead: { id: "l-1", name: "Ana", isTest: false }, conversation: conv({ instagramConnectionId: null }),
    });
    const result = await processIncomingInstagram(event());

    expect(m.getOrCreateConversation).toHaveBeenCalledWith("t-1", "ig:99001122", undefined, { originChannel: "instagram" });
    expect(db.conversation.updateMany).toHaveBeenCalledWith({ where: { id: "c-1", tenantId: "t-1" }, data: { instagramConnectionId: "ig-1" } });
    expect(m.runAgentTurn).toHaveBeenCalledWith(expect.objectContaining({ userMessage: "Oi", incomingMessageKeyId: "ig:mid-1" }));
    expect(m.sendInstagramText).toHaveBeenCalledWith({ igUserId: "1784", accessToken: "dec:tok" }, "99001122", "Olá, Ana!");
    expect(db.message.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { whatsappMessageId: "ig:out-1" } }));
    expect(result).toEqual({ status: "replied", conversationId: "c-1" });
  });

  it("contato sem nome: preenche pelo perfil; falha do perfil não quebra o fluxo", async () => {
    m.getOrCreateConversation.mockResolvedValue({ lead: { id: "l-1", name: null, isTest: false }, conversation: conv() });
    m.getUserProfile.mockResolvedValueOnce({ username: "ana.s" });
    await processIncomingInstagram(event());
    expect(m.getOrCreateConversation).toHaveBeenLastCalledWith("t-1", "ig:99001122", "@ana.s", { originChannel: "instagram", whatsappName: "@ana.s" });

    m.getUserProfile.mockRejectedValueOnce(new Error("graph fora"));
    await expect(processIncomingInstagram(event({ mid: "mid-2" }))).resolves.toMatchObject({ status: "replied" });
  });

  it("o mesmo mid duas vezes responde uma só", async () => {
    await processIncomingInstagram(event());
    db.message.findUnique.mockResolvedValue({ id: "ja-gravada" });
    const again = await processIncomingInstagram(event());

    expect(again).toEqual({ status: "ignored", reason: "duplicate" });
    expect(m.runAgentTurn).toHaveBeenCalledTimes(1);
    expect(m.sendInstagramText).toHaveBeenCalledTimes(1);
  });

  it("corrida entre duas entregas: a violação do índice único vira duplicada, sem erro", async () => {
    m.runAgentTurn.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    await expect(processIncomingInstagram(event())).resolves.toEqual({ status: "ignored", reason: "duplicate" });
    expect(m.sendInstagramText).not.toHaveBeenCalled();
  });

  it("conta desconhecida ou desconectada é ignorada", async () => {
    db.instagramConnection.findFirst.mockResolvedValue(null);
    await expect(processIncomingInstagram(event())).resolves.toEqual({ status: "ignored", reason: "no_connection" });
    expect(m.getOrCreateConversation).not.toHaveBeenCalled();
  });

  it("eco da equipe pelo app grava mensagem humana, pausa o agente e não o aciona", async () => {
    const result = await processIncomingInstagram(event({ senderId: "1784", recipientId: "99001122", isEcho: true, text: "Já te respondo" }));

    expect(m.getOrCreateConversation).toHaveBeenCalledWith("t-1", "ig:99001122", undefined, { originChannel: "manual" });
    expect(m.appendMessage).toHaveBeenCalledWith("c-1", "assistant", "Já te respondo", "human", "ig:mid-1", undefined, undefined, undefined, { via: "phone", userId: null });
    expect(db.conversation.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ agentPaused: true, needsHuman: false }) }));
    expect(m.runAgentTurn).not.toHaveBeenCalled();
    expect(m.sendInstagramText).not.toHaveBeenCalled();
    expect(result.status).toBe("recorded");
  });

  it("eco da resposta que acabamos de enviar não vira mensagem humana nem pausa o agente", async () => {
    db.message.findFirst.mockResolvedValue({ id: "r-1", whatsappMessageId: null });
    const result = await processIncomingInstagram(event({ senderId: "1784", recipientId: "99001122", isEcho: true, text: "Olá, Ana!" }));

    expect(result).toEqual({ status: "ignored", reason: "echo" });
    expect(m.appendMessage).not.toHaveBeenCalled();
    expect(db.conversation.update).not.toHaveBeenCalled();
  });

  it("agentReplies=false só registra para a equipe", async () => {
    db.instagramConnection.findFirst.mockResolvedValue({ ...CONN, agentReplies: false });
    const result = await processIncomingInstagram(event());

    expect(m.appendMessage).toHaveBeenCalledWith("c-1", "user", "Oi", undefined, "ig:mid-1");
    expect(m.runAgentTurn).not.toHaveBeenCalled();
    expect(m.sendInstagramText).not.toHaveBeenCalled();
    expect(result.status).toBe("recorded");
  });

  it("agente pausado, desligado ou sem cota: nada é enviado", async () => {
    m.runAgentTurn.mockResolvedValue({ reply: "", toolsUsed: [], status: "human_handling" });
    await expect(processIncomingInstagram(event())).resolves.toMatchObject({ status: "recorded", reason: "human_handling" });
    expect(m.sendInstagramText).not.toHaveBeenCalled();
  });

  it("anexo: grava [anexo] e responde uma única vez que só dá para texto", async () => {
    const photo = event({ text: undefined, attachments: [{ type: "image" }] });
    const first = await processIncomingInstagram(photo);

    expect(m.appendMessage).toHaveBeenCalledWith("c-1", "user", "[anexo]", undefined, "ig:mid-1");
    expect(m.runAgentTurn).not.toHaveBeenCalled();
    expect(m.sendInstagramText).toHaveBeenCalledWith(expect.anything(), "99001122", INSTAGRAM_TEXT_ONLY_NOTICE);
    expect(first.status).toBe("replied");

    // Segunda foto seguida: o último que dissemos já foi o aviso.
    db.message.findFirst.mockResolvedValue({ content: INSTAGRAM_TEXT_ONLY_NOTICE });
    const second = await processIncomingInstagram({ ...photo, mid: "mid-2" });
    expect(second.status).toBe("recorded");
    expect(m.sendInstagramText).toHaveBeenCalledTimes(1);
  });

  it("fora da janela de 24 h a resposta do agente não sai e a conversa sobe para a equipe", async () => {
    db.conversation.findFirst.mockResolvedValue({
      lastInboundAt: new Date(Date.now() - 25 * 3600_000), lead: { phone: "ig:99001122" },
      instagramConnection: { id: "ig-1", tenantId: "t-1", status: "connected", igUserId: "1784", accessTokenEncrypted: "tok" },
    });
    const result = await processIncomingInstagram(event());

    expect(m.sendInstagramText).not.toHaveBeenCalled();
    expect(db.conversation.updateMany).toHaveBeenCalledWith({ where: { id: "c-1", tenantId: "t-1" }, data: { needsHuman: true } });
    expect(result).toEqual({ status: "error", conversationId: "c-1", reason: "window" });
  });
});

describe("sendInstagramReply", () => {
  const send = (extra = {}) => sendInstagramReply({ tenantId: "t-1", conversationId: "c-1", text: " Oi! ", author: { userId: "u-1", support: false }, ...extra });

  it("envia, grava a mensagem humana e ancora o id do Instagram", async () => {
    const result = await send();
    expect(result).toMatchObject({ ok: true, messageId: "out-1" });
    expect(db.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "c-1", tenantId: "t-1" } }));
    expect(m.sendInstagramText).toHaveBeenCalledWith({ igUserId: "1784", accessToken: "dec:tok" }, "99001122", "Oi!");
    expect(db.message.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ role: "assistant", sentBy: "human", whatsappMessageId: "ig:out-1", sentVia: "panel", sentByUserId: "u-1" }),
    }));
  });

  it("fora da janela não envia e devolve o erro de janela", async () => {
    db.conversation.findFirst.mockResolvedValue({
      lastInboundAt: new Date(Date.now() - 24 * 3600_000 - 1000), lead: { phone: "ig:99001122" },
      instagramConnection: { id: "ig-1", tenantId: "t-1", status: "connected", igUserId: "1784", accessTokenEncrypted: "tok" },
    });
    expect(await send()).toEqual({
      ok: false, code: "window",
      error: "Passaram mais de 24 horas desde a última mensagem do contato — o Instagram não permite responder agora.",
    });
    expect(m.sendInstagramText).not.toHaveBeenCalled();
    expect(db.message.create).not.toHaveBeenCalled();
  });

  it("token recusado marca a conexão em erro e não grava a mensagem", async () => {
    m.sendInstagramText.mockResolvedValue({ ok: false, error: "OAuthException", code: "token" });
    const result = await send();

    expect(result).toMatchObject({ ok: false, code: "token" });
    expect(db.instagramConnection.updateMany).toHaveBeenCalledWith({
      where: { id: "ig-1", tenantId: "t-1" }, data: expect.objectContaining({ status: "error", lastError: expect.any(String) }),
    });
    expect(db.message.create).not.toHaveBeenCalled();
  });

  it("conexão desconectada ou conversa que não é do Instagram não envia", async () => {
    db.conversation.findFirst.mockResolvedValue({
      lastInboundAt: new Date(), lead: { phone: "ig:99001122" },
      instagramConnection: { id: "ig-1", tenantId: "t-1", status: "disconnected", igUserId: "1784", accessTokenEncrypted: "tok" },
    });
    expect(await send()).toMatchObject({ ok: false, code: "connection" });
    db.conversation.findFirst.mockResolvedValue({ lastInboundAt: new Date(), lead: { phone: "5511999990000" }, instagramConnection: null });
    expect(await send()).toMatchObject({ ok: false, code: "conversation" });
    expect(m.sendInstagramText).not.toHaveBeenCalled();
  });
});
