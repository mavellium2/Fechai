import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage, WhatsAppProvider } from "@/modules/whatsapp/provider";

/**
 * Ordem das checagens da entrada do WhatsApp. Cada saída antecipada precisa
 * acontecer antes do efeito seguinte: quem é barrado não cria cadastro, não
 * baixa mídia e não aciona o agente.
 */

const mocks = vi.hoisted(() => ({
  instance: vi.fn(), messageFindUnique: vi.fn(), messageFindFirst: vi.fn(), conversationUpdate: vi.fn(), conversationUpdateMany: vi.fn(),
  rateLimit: vi.fn(), isPhoneBlocked: vi.fn(), getOrCreateConversation: vi.fn(), appendMessage: vi.fn(),
  resolveAgent: vi.fn(), runAgentTurn: vi.fn(), sendAgentReply: vi.fn(), handleBlockButton: vi.fn(),
  teamLink: vi.fn(), learnLid: vi.fn(), handoffGroup: vi.fn(), survey: vi.fn(), adOrigin: vi.fn(), media: vi.fn(),
  unitAgentId: vi.fn(), closeNotices: vi.fn(), firstReply: vi.fn(), trail: vi.fn(), moveStage: vi.fn(), reflect: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    whatsappInstance: { findFirst: mocks.instance },
    message: { findUnique: mocks.messageFindUnique, findFirst: mocks.messageFindFirst },
    conversation: { update: mocks.conversationUpdate, updateMany: mocks.conversationUpdateMany },
  },
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.rateLimit }));
vi.mock("@/modules/units/units", () => ({ unitAgentId: mocks.unitAgentId }));
vi.mock("@/modules/reports/events", () => ({ recordReportEvent: vi.fn(async () => {}) }));
vi.mock("@/modules/whatsapp/blocklist", () => ({ isPhoneBlocked: mocks.isPhoneBlocked }));
vi.mock("@/modules/agent-engine/conversation", () => ({
  appendMessage: mocks.appendMessage, getOrCreateConversation: mocks.getOrCreateConversation,
}));
vi.mock("@/modules/agent-engine/orchestrator", () => ({ resolveAgent: mocks.resolveAgent, runAgentTurn: mocks.runAgentTurn }));
vi.mock("@/modules/agent-engine/handoff", () => ({ notifyHandoffGroup: vi.fn(async () => {}) }));
vi.mock("@/modules/agent-engine/handoff-notice", () => ({
  closeHandoffNoticesTimed: mocks.closeNotices, markHandoffFirstReply: mocks.firstReply,
}));
vi.mock("@/modules/crm/automatic-stage", () => ({ moveLeadToStage: mocks.moveStage }));
vi.mock("@/modules/crm/trail", () => ({ recordCrmTrail: mocks.trail, secondsBetween: () => 30 }));
vi.mock("@/modules/crm/handoff-group", () => ({ handleHandoffGroupEvent: mocks.handoffGroup }));
vi.mock("@/modules/crm/handoff-panel", () => ({ reflectHandoffInGroup: mocks.reflect, teamMemberName: async () => "Ana" }));
vi.mock("@/modules/crm/phone-reply", () => ({ phoneReplyGroupText: { known: (name: string) => `foi ${name}`, unknown: () => "quem foi?" } }));
vi.mock("@/modules/crm/team-whatsapp-command", () => ({ handleTeamLinkCommand: mocks.teamLink }));
vi.mock("@/modules/crm/team-whatsapp", () => ({ learnTeamMemberLid: mocks.learnLid }));
vi.mock("@/modules/satisfaction/capture", () => ({ handleSurveyReply: mocks.survey }));
vi.mock("@/modules/satisfaction/echo", () => ({ isSurveyOutbound: async () => false }));
vi.mock("@/modules/campaign-reports/record", () => ({ recordLeadAdOrigin: mocks.adOrigin }));
vi.mock("@/modules/whatsapp/automated-echo", () => ({ isOwnReminderEcho: async () => false }));
vi.mock("@/modules/whatsapp/send-agent-reply", () => ({ sendAgentReply: mocks.sendAgentReply }));
vi.mock("@/modules/whatsapp/button-reply", () => ({
  handleBlockButton: mocks.handleBlockButton, isBlockButton: (text: string) => text === "Bloquear",
}));
vi.mock("@/modules/whatsapp/instances", () => ({
  agentRepliesOn: (row: { agentReplies?: boolean }) => row.agentReplies !== false,
  isWhatsappProviderName: () => true,
  setConversationChannel: vi.fn(async () => {}),
}));

import { processIncomingWhatsapp } from "@/modules/whatsapp/process-incoming";
import { SuppressedContactError } from "@/modules/whatsapp/contact-suppression";

const provider = (name: string) => ({ name, getMediaAsBase64: mocks.media }) as unknown as WhatsAppProvider;
const BASE: IncomingMessage = {
  instanceExternalId: "numero-1", fromPhone: "5511999999999", fromName: "Maria", text: "Oi",
  isGroup: false, hasAudio: false, messageKeyId: "msg-1",
};
const receive = (over: Partial<IncomingMessage> = {}, name = "evolution") => processIncomingWhatsapp({ ...BASE, ...over }, provider(name));
const row = (over: Record<string, unknown> = {}) => ({
  id: "inst-1", unitId: null, tenantId: "conta-1", status: "connected", agentReplies: true,
  tenant: { whatsappIgnoreGroups: true, evolutionWhatsappEnabled: true }, ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.instance.mockResolvedValue(row());
  mocks.rateLimit.mockResolvedValue({ allowed: true });
  mocks.isPhoneBlocked.mockResolvedValue(false);
  mocks.messageFindUnique.mockResolvedValue(null);
  mocks.messageFindFirst.mockResolvedValue(null);
  mocks.conversationUpdate.mockResolvedValue({});
  mocks.conversationUpdateMany.mockResolvedValue({ count: 1 });
  mocks.getOrCreateConversation.mockResolvedValue({
    lead: { id: "lead-1", isTest: false },
    conversation: { id: "conv-1", leadId: "lead-1", agentId: null, isTest: false, assignedUserId: null },
  });
  mocks.appendMessage.mockResolvedValue({ id: "m-1", createdAt: new Date("2026-12-01T12:00:00Z") });
  mocks.resolveAgent.mockResolvedValue({ id: "agente-1", stopOnEmoji: true, listenAudio: false });
  mocks.runAgentTurn.mockResolvedValue({ reply: "Olá!", status: "ok", replyMessageId: "m-2" });
  mocks.handleBlockButton.mockResolvedValue({ handled: true });
  mocks.teamLink.mockResolvedValue({ handled: false });
  mocks.handoffGroup.mockResolvedValue({ handled: false });
  mocks.survey.mockResolvedValue({ handled: false });
  mocks.unitAgentId.mockResolvedValue(null);
  mocks.closeNotices.mockResolvedValue({ closed: 0, since: null });
});

const nothingHappened = () => {
  expect(mocks.getOrCreateConversation).not.toHaveBeenCalled();
  expect(mocks.media).not.toHaveBeenCalled();
  expect(mocks.appendMessage).not.toHaveBeenCalled();
  expect(mocks.runAgentTurn).not.toHaveBeenCalled();
};

describe("barrado antes de abrir conversa", () => {
  it("instância desconhecida ou desconectada", async () => {
    for (const value of [null, row({ status: "disconnected" })]) {
      mocks.instance.mockResolvedValue(value);
      expect((await receive()).body).toEqual({ ignored: "instância desconhecida ou desconectada" });
    }
    expect(mocks.isPhoneBlocked).not.toHaveBeenCalled();
    nothingHappened();
  });

  it("QR desligado pelo admin não vale para a Meta", async () => {
    mocks.instance.mockResolvedValue(row({ tenant: { whatsappIgnoreGroups: true, evolutionWhatsappEnabled: false } }));
    expect((await receive()).body).toEqual({ ignored: "whatsapp por QR desligado pelo administrador" });
    nothingHappened();
    await receive({}, "meta");
    expect(mocks.runAgentTurn).toHaveBeenCalledOnce();
  });

  it("número bloqueado nem chega ao comando da equipe", async () => {
    mocks.isPhoneBlocked.mockResolvedValue(true);
    expect((await receive()).body).toEqual({ ignored: "número bloqueado" });
    expect(mocks.teamLink).not.toHaveBeenCalled();
    nothingHappened();
  });

  it("comando da equipe e grupo de transbordo valem mesmo com grupos ignorados", async () => {
    const group = { isGroup: true, groupSender: { phone: "5511888888888", lid: "1@lid" } } as Partial<IncomingMessage>;
    mocks.teamLink.mockResolvedValueOnce({ handled: true });
    expect((await receive(group)).body).toEqual({ ok: true, silent: "whatsapp da equipe" });
    expect(mocks.learnLid).not.toHaveBeenCalled();
    mocks.handoffGroup.mockResolvedValueOnce({ handled: true });
    expect((await receive(group)).body).toEqual({ ok: true, silent: "grupo de transbordo" });
    expect(mocks.learnLid).toHaveBeenCalledWith("conta-1", "5511888888888", "1@lid");
    expect((await receive(group)).body).toEqual({ ignored: "grupo" });
    expect(mocks.isPhoneBlocked).not.toHaveBeenCalled();
    nothingHappened();
  });

  it("mensagem repetida não gasta o limite de taxa", async () => {
    mocks.messageFindUnique.mockResolvedValue({ id: "ja-existe" });
    expect((await receive()).body).toEqual({ ok: true, silent: "mensagem já registrada" });
    expect(mocks.rateLimit).not.toHaveBeenCalled();
    nothingHappened();
  });

  it("limite de taxa: a Meta deve reentregar, a Evolution não", async () => {
    mocks.rateLimit.mockResolvedValue({ allowed: false });
    expect(await receive({}, "meta")).toEqual({ body: { error: "limite de taxa" }, status: 429 });
    expect(await receive()).toEqual({ body: { ignored: "limite de taxa" } });
    nothingHappened();
  });
});

describe("mensagem do contato", () => {
  it("contato eliminado (LGPD) vira ignorado; outro erro sobe", async () => {
    mocks.getOrCreateConversation.mockRejectedValueOnce(new SuppressedContactError());
    expect((await receive()).body).toEqual({ ignored: "número bloqueado" });
    mocks.getOrCreateConversation.mockRejectedValueOnce(new Error("banco fora"));
    await expect(receive()).rejects.toThrow("banco fora");
  });

  it("repetida que passou pela primeira checagem para antes da origem do anúncio", async () => {
    mocks.messageFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "corrida" });
    const reply = await receive({ adOrigin: { sourceId: "1" } as IncomingMessage["adOrigin"] });
    expect(reply.body).toEqual({ ok: true, silent: "mensagem já registrada" });
    expect(mocks.adOrigin).not.toHaveBeenCalled();
    expect(mocks.runAgentTurn).not.toHaveBeenCalled();
  });

  it("conversa sem agente fica com o agente da unidade do número", async () => {
    mocks.instance.mockResolvedValue(row({ unitId: "unidade-2" }));
    mocks.unitAgentId.mockResolvedValue("agente-unidade");
    mocks.resolveAgent.mockResolvedValue({ id: "agente-unidade", listenAudio: false });
    await receive();
    expect(mocks.resolveAgent).toHaveBeenCalledWith("conta-1", "agente-unidade");
    expect(mocks.conversationUpdateMany).toHaveBeenCalledWith({
      where: { id: "conv-1", tenantId: "conta-1", agentId: null }, data: { agentId: "agente-unidade" },
    });
  });

  it("nota da pesquisa e pedido para parar não viram mensagem nem turno", async () => {
    mocks.survey.mockResolvedValueOnce({ handled: true });
    expect((await receive({ text: "5" })).body).toEqual({ ok: true, silent: "pesquisa de satisfação" });
    expect((await receive({ text: "Bloquear", viaButton: true })).body).toEqual({ ok: true, silent: "pediu para parar (botão)" });
    expect(mocks.appendMessage).not.toHaveBeenCalled();
    expect(mocks.runAgentTurn).not.toHaveBeenCalled();
  });

  it("pedido para parar que não foi registrado segue para o agente", async () => {
    mocks.handleBlockButton.mockResolvedValue({ handled: false });
    await receive({ text: "Bloquear", viaButton: true });
    expect(mocks.runAgentTurn).toHaveBeenCalledOnce();
  });

  it("bloqueado durante o turno não recebe a resposta", async () => {
    mocks.isPhoneBlocked.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    expect((await receive()).body).toEqual({ ignored: "número bloqueado" });
    expect(mocks.sendAgentReply).not.toHaveBeenCalled();
  });

  it("turno calado não envia; falha no turno ou no envio pede reentrega", async () => {
    mocks.runAgentTurn.mockResolvedValueOnce({ reply: "", status: "human_handling" });
    expect((await receive()).body).toEqual({ ok: true, silent: "human_handling" });
    expect(mocks.sendAgentReply).not.toHaveBeenCalled();
    mocks.runAgentTurn.mockRejectedValueOnce(new Error("falhou"));
    expect(await receive()).toEqual({ body: { error: "falha" }, status: 500 });
    mocks.sendAgentReply.mockRejectedValueOnce(new Error("falhou"));
    expect(await receive()).toEqual({ body: { error: "falha" }, status: 500 });
  });
});

describe("equipe respondendo pelo celular", () => {
  it("fora de grupo; e em grupo aceito não registra nada", async () => {
    mocks.instance.mockResolvedValue(row({ tenant: { whatsappIgnoreGroups: false, evolutionWhatsappEnabled: true } }));
    expect((await receive({ isFromMe: true, isGroup: true })).body).toEqual({ ok: true, silent: "fromMe ignorado" });
    nothingHappened();
  });

  it("a resposta que encerra a espera grava a trilha e avisa o grupo; a seguinte não", async () => {
    mocks.closeNotices.mockResolvedValueOnce({ closed: 1, since: new Date("2026-12-01T11:59:30Z") });
    expect((await receive({ isFromMe: true, text: "Posso ajudar?" })).body).toEqual({ ok: true, silent: "manual pelo whatsapp" });
    expect(mocks.appendMessage).toHaveBeenCalledWith("conv-1", "assistant", "Posso ajudar?", "human", "msg-1",
      undefined, undefined, undefined, { via: "phone", userId: null });
    expect(mocks.trail).toHaveBeenCalledOnce();
    expect(mocks.reflect).toHaveBeenCalledWith("conta-1", "conv-1", "quem foi?");
    await receive({ isFromMe: true, text: "Mais uma coisa" });
    expect(mocks.trail).toHaveBeenCalledOnce();
    expect(mocks.reflect).toHaveBeenCalledOnce();
    expect(mocks.moveStage).toHaveBeenCalledTimes(2);
  });

  it("conversa de teste não mexe no CRM nem no grupo", async () => {
    mocks.getOrCreateConversation.mockResolvedValue({
      lead: { id: "lead-1", isTest: true }, conversation: { id: "conv-1", leadId: "lead-1", isTest: true, assignedUserId: "u-1" },
    });
    mocks.closeNotices.mockResolvedValue({ closed: 1, since: null });
    await receive({ isFromMe: true, text: "teste" });
    expect(mocks.conversationUpdate).toHaveBeenCalledOnce();
    for (const effect of [mocks.trail, mocks.moveStage, mocks.reflect, mocks.firstReply]) expect(effect).not.toHaveBeenCalled();
  });
});
