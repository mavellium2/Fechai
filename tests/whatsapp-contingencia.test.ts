import { afterEach, describe, expect, it, vi } from "vitest";
import { EvolutionProvider } from "@/modules/whatsapp/evolution";
import { qrCause, qrConnectionSignal } from "@/modules/whatsapp/qr-disconnect";
import { QrSendBlocked, reserveQrSend } from "@/modules/whatsapp/qr-limit";

const evaluate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/redis", () => ({ redis: { eval: evaluate } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("sinais de queda da Evolution", () => {
  it.each([
    [403, "banido"], ["banned", "banido"], [401, "logout"], ["device_removed", "logout"],
    [428, "desconectado"], [500, "desconectado"], [undefined, "desconectado"],
  ])("classifica o motivo de sessão %s", (statusReason, kind) => {
    expect(qrCause({ statusReason })).toBe(kind);
    expect(qrCause({ disconnectionReasonCode: statusReason })).toBe(kind);
  });

  it("separa recusa HTTP de restrição da sessão e de instância apagada", async () => {
    const qr = new EvolutionProvider();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ instance: { state: "close", statusReason: 403 } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 })));
    expect(await qr.getConnectionState("linha")).toMatchObject({ reachable: false });
    expect(await qr.getConnectionState("linha")).toMatchObject({ reachable: true, cause: "banido" });
    expect(await qr.getConnectionState("linha")).toMatchObject({ reachable: true, exists: false });
  });

  it("ignora evento antigo e LID e descarta o motivo histórico de uma sessão aberta", async () => {
    const event = { event: "CONNECTION_UPDATE", instance: "linha", data: { state: "close", statusReason: 401 }, sender: "5511000000000@lid" };
    expect(qrConnectionSignal({ ...event, date_time: "2020-01-01" })).toBeNull();
    expect(qrConnectionSignal(event)?.data).not.toHaveProperty("qrPhone");
    expect(qrConnectionSignal({ ...event, sender: "5511000000000:1@s.whatsapp.net" })?.data)
      .toMatchObject({ qrPhone: "5511000000000", qrCloseKind: "logout" });
    vi.stubEnv("EVOLUTION_API_URL", "https://qr.invalid");
    vi.stubEnv("EVOLUTION_API_KEY", "teste");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([
      { name: "outra", connectionStatus: "close", disconnectionReasonCode: 403 },
      { name: "linha", connectionStatus: "open", disconnectionReasonCode: 403 },
    ])));
    expect((await new EvolutionProvider().getQrDetails("linha"))?.cause).toBeUndefined();
  });
});

describe("freio de saída do QR", () => {
  it("barra antes do POST e libera a resposta direta de texto e voz", async () => {
    const qr = new EvolutionProvider();
    vi.spyOn(qr, "getConnectedPhone").mockResolvedValue("5511000000000");
    const post = vi.fn(async () => Response.json({ key: { id: "enviada" } }));
    vi.stubGlobal("fetch", post);
    evaluate.mockResolvedValueOnce(1).mockResolvedValueOnce(24);
    await expect(qr.sendMessage("linha", "5511000000001", "aviso")).rejects.toThrow("minuto");
    await expect(qr.sendGroupMessage("linha", "123@g.us", "aviso")).rejects.toThrow("24 horas");
    expect(post).not.toHaveBeenCalled();
    await qr.reply.sendMessage("linha", "5511000000001", "resposta");
    await qr.reply.sendAudio("linha", "5511000000001", { base64: "YQ==", mime: "audio/ogg" });
    expect(post).toHaveBeenCalledTimes(2);
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(evaluate.mock.calls[0][2]).not.toContain("5511000000000");
  });

  it("bloqueia iniciativas sem número identificado ou Redis disponível", async () => {
    await expect(reserveQrSend(null)).rejects.toBeInstanceOf(QrSendBlocked);
    expect(evaluate).not.toHaveBeenCalled();
    evaluate.mockRejectedValueOnce(new Error("indisponível"));
    await expect(reserveQrSend("5511000000000")).rejects.toBeInstanceOf(QrSendBlocked);
  });
});
