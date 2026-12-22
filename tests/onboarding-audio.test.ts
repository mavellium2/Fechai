import { beforeEach, describe, expect, it, vi } from "vitest";
import { composeAnswer, MAX_AUDIO_BYTES } from "@/modules/onboarding-chat/composer";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), transcribe: vi.fn(), require: vi.fn(), limit: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { onboardingSession: { findFirst: mocks.session } } }));
vi.mock("@/modules/ai/transcribe", () => ({ transcribeAudio: mocks.transcribe }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/modules/onboarding-chat/session", () => ({ chatOnboardingEnabled: () => true }));
vi.mock("@/lib/session", () => ({ requirePermission: mocks.require, PermissionDeniedError: class extends Error {} }));
import { POST } from "@/app/api/onboarding/audio/route";

const audio = (body = "voz", mime = "audio/webm;codecs=opus") =>
  new Request("http://localhost/api/onboarding/audio", { method: "POST", headers: { "content-type": mime }, body });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ id: "sessao" });
  mocks.require.mockResolvedValue({ tenantId: "conta" });
  mocks.limit.mockResolvedValue({ allowed: true });
  mocks.transcribe.mockResolvedValue("  De segunda a sexta. ");
});

describe("respostas do onboarding", () => {
  it("habilita enviar só com a seleção e inclui o complemento uma vez", () => {
    expect(composeAnswer([], " ")).toBe("");
    expect(composeAnswer(["Limpeza", "Avaliação"], "  ")).toBe("Limpeza, Avaliação");
    expect(composeAnswer(["Limpeza"], "  Clareamento ")).toBe("Limpeza, Clareamento");
    expect(composeAnswer([], "  Olá  ")).toBe("Olá");
  });
  it("usa a sessão da conta e só retorna o rascunho de texto", async () => {
    const result = await POST(audio());
    expect(mocks.require).toHaveBeenCalledWith("conta:gerenciar");
    expect(mocks.session).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "conta", status: { in: ["coletando", "testando"] } }),
    }));
    expect(mocks.transcribe).toHaveBeenCalledWith(Buffer.from("voz").toString("base64"), "audio/webm");
    expect(await result.json()).toEqual({ text: "De segunda a sexta." });
    expect(result.headers.get("cache-control")).toBe("no-store");
  });
  it("rejeita fluxo encerrado, limite e arquivo inválido antes de chamar IA", async () => {
    mocks.session.mockResolvedValueOnce(null);
    expect((await POST(audio())).status).toBe(409);
    mocks.limit.mockResolvedValueOnce({ allowed: false });
    expect((await POST(audio())).status).toBe(429);
    expect((await POST(audio("x", "text/plain"))).status).toBe(415);
    expect((await POST(audio(""))).status).toBe(400);
    expect((await POST(audio("x".repeat(MAX_AUDIO_BYTES + 1)))).status).toBe(413);
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });
  it("recusa transcrição vazia ou longa sem expor dados do provedor", async () => {
    mocks.transcribe.mockResolvedValueOnce(null).mockResolvedValueOnce("x".repeat(2001)).mockRejectedValueOnce(Error("segredo"));
    expect((await POST(audio())).status).toBe(422);
    expect((await POST(audio())).status).toBe(400);
    const error = await POST(audio());
    expect(error.status).toBe(503);
    expect(await error.text()).not.toContain("segredo");
  });
});
