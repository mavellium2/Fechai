import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  superadmin: vi.fn(),
  access: vi.fn(),
  approval: vi.fn(),
  conversation: { findMany: vi.fn(), findFirst: vi.fn() },
  message: { findMany: vi.fn(), findFirst: vi.fn() },
  survey: { findMany: vi.fn(), findFirst: vi.fn() },
  audit: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ requireSuperadmin: mocks.superadmin }));
vi.mock("@/lib/prisma", () => ({
  prisma: { conversation: mocks.conversation, message: mocks.message, satisfactionSurvey: mocks.survey },
}));
vi.mock("@/modules/admin/support-access", () => ({ currentSupportAccess: mocks.access }));
vi.mock("@/modules/admin/support-conversation-access", () => ({ hasSupportConversationAccess: mocks.approval }));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: mocks.audit }));

import { GET } from "@/app/(admin)/admin/suporte/conversas/[conversationId]/audio/[kind]/[id]/route";
import {
  getSupportConversationReader,
  listSupportConversations,
  readSupportConversation,
  readSupportConversationCursor,
} from "@/modules/admin/support-conversations";

const access = {
  actorId: "admin-1", tenantId: "tenant-a", accessId: "support-1",
  ticket: "OP-19", reason: "Conferir entrega de áudio",
};
const conversation = {
  id: "conversa-a", tenantId: access.tenantId, isTest: false, tenant: { status: "active" },
  lead: { tenantId: access.tenantId, isTest: false },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("AUTH_SECRET", "segredo-para-teste-sintetico-de-audio");
  vi.stubEnv("BUNNY_AUDIO_HOST", "storage.example.test");
  vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "private-voice");
  vi.stubEnv("BUNNY_AUDIO_ACCESS_KEY", "fixture-key");
  mocks.superadmin.mockResolvedValue({ user: { id: access.actorId, email: "admin@example.test" } });
  mocks.access.mockResolvedValue(access);
  mocks.approval.mockResolvedValue(true);
  mocks.audit.mockResolvedValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function audio(kind = "message", id = "message-a", range?: string) {
  const request = (query = "") => GET(new Request(`https://app.example.test/admin/suporte/conversas/conversa-a/audio/${kind}/${id}${query}`,
    { headers: range ? { Range: range } : {} }), { params: Promise.resolve({ conversationId: conversation.id, kind, id }) });
  const response = await request();
  return response.status === 307 ? request(response.headers.get("location")!) : response;
}

describe("consultas privadas do suporte", () => {
  it("não consulta conversas sem sessão ou aprovação e exige a guarda do superadmin", async () => {
    mocks.superadmin.mockRejectedValueOnce(new Error("sem segundo fator"));
    await expect(audio()).rejects.toThrow("sem segundo fator");
    expect(mocks.superadmin).toHaveBeenCalledWith({ allowSupport: true });

    mocks.access.mockResolvedValueOnce(null);
    expect((await audio()).status).toBe(403);
    expect(mocks.approval).not.toHaveBeenCalled();

    mocks.approval.mockResolvedValueOnce(false);
    expect((await audio()).status).toBe(403);
    expect(mocks.message.findFirst).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("lista de forma paginada no tenant ativo e registra a consulta sem nomes", async () => {
    const reader = await getSupportConversationReader();
    const date = new Date("2026-12-08T01:02:03.000Z");
    const cursor = readSupportConversationCursor({ antes: date.toISOString(), id: "mais-nova" });
    mocks.conversation.findMany.mockResolvedValueOnce(
      Array.from({ length: 26 }, (_, index) => ({ id: `conversa-${index}`, lead: { name: "Dado pessoal sintético" }, updatedAt: date })),
    );

    const result = await listSupportConversations(reader!, cursor);
    expect(result?.items).toHaveLength(25);
    expect(result?.older).toEqual({ date, id: "conversa-24" });
    expect(mocks.conversation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: access.tenantId, isTest: false, tenant: { status: "active" }, lead: { tenantId: access.tenantId, isTest: false },
      OR: [{ updatedAt: { lt: date } }, { updatedAt: date, id: { lt: "mais-nova" } }],
    }, take: 26 }));
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      event: "admin.support_conversation_list_viewed", tenantId: access.tenantId,
      target: { id: access.accessId, type: "SupportAccess" },
    }));
    expect(JSON.stringify(mocks.audit.mock.calls[0])).not.toContain("Dado pessoal sintético");
  });

  it("respeita a conta no detalhe e não entrega o texto quando a aprovação é revogada durante a consulta", async () => {
    const reader = await getSupportConversationReader();
    mocks.conversation.findFirst.mockResolvedValueOnce({ id: conversation.id, lead: { name: "Paciente de teste" } });
    mocks.message.findMany.mockResolvedValueOnce([{ id: "m", role: "user", content: "Texto privado", audioUrl: "internal" }]);
    mocks.survey.findMany.mockResolvedValueOnce([]);
    mocks.approval.mockResolvedValueOnce(false);

    expect(await readSupportConversation(reader!, conversation.id, null)).toBeNull();
    expect(mocks.conversation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: conversation }));
    expect(mocks.message.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { conversation, role: { in: ["user", "assistant"] } },
    }));
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("não entrega texto se o evento de leitura não puder ser gravado", async () => {
    const reader = await getSupportConversationReader();
    mocks.conversation.findFirst.mockResolvedValueOnce({ id: conversation.id, lead: { name: "Paciente de teste" } });
    mocks.message.findMany.mockResolvedValueOnce([{ id: "m", role: "user", content: "Texto privado", audioUrl: "internal" }]);
    mocks.survey.findMany.mockResolvedValueOnce([]);
    mocks.audit.mockResolvedValueOnce(false);

    expect(await readSupportConversation(reader!, conversation.id, null)).toBeNull();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      event: "admin.support_conversation_viewed", target: { id: conversation.id, type: "Conversation" },
    }));
    expect(JSON.stringify(mocks.audit.mock.calls[0])).not.toContain("Texto privado");
  });

  it("protege o áudio com as mesmas guardas, recorte e auditoria antes de ler a origem", async () => {
    mocks.message.findFirst.mockResolvedValue({ audioUrl: "private:voz/tenant-a/conversa-a/media-a.ogg" });
    mocks.audit.mockResolvedValueOnce(false);
    expect((await audio()).status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();

    mocks.fetch.mockResolvedValueOnce(new Response("vo", { status: 206, headers: { "content-range": "bytes 0-1/5" } }));
    const response = await audio("message", "message-a", "bytes=0-1");
    expect(response.status).toBe(206);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toBe("audio/ogg");
    expect(await response.text()).toBe("vo");
    expect(mocks.message.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "message-a", conversation, role: { in: ["user", "assistant"] } },
    }));
    expect(mocks.audit).toHaveBeenLastCalledWith(expect.objectContaining({
      event: "admin.support_audio_viewed", target: { id: "message-a", type: "Message" },
      meta: { accessId: access.accessId, ticket: access.ticket, conversationId: conversation.id },
    }));
    expect(mocks.audit.mock.invocationCallOrder.at(-1)).toBeLessThan(mocks.fetch.mock.invocationCallOrder[0]);
  });

  it("recusa a mídia de outra conversa ou o áudio de uma URL externa", async () => {
    mocks.survey.findFirst.mockResolvedValueOnce({ commentAudioUrl: "private:voz/tenant-a/conversa-b/media-a.ogg" });
    expect((await audio("survey", "survey-a")).status).toBe(404);
    expect(mocks.survey.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "survey-a", tenantId: access.tenantId, conversation, isTest: false },
    }));
    mocks.message.findFirst.mockResolvedValueOnce({ audioUrl: "https://untrusted.example.test/voice.ogg" });
    expect((await audio()).status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
