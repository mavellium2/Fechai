import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s".repeat(32);
const VERIFY = "v".repeat(40);

const prismaMock = vi.hoisted(() => ({
  instagramConnection: { findFirst: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/modules/units/units", () => ({ resolveUnitId: vi.fn(async (_t: string, u?: string | null) => u ?? "unit1") }));
vi.mock("@/modules/audit/log", () => ({ recordAudit: vi.fn() }));
const processIncoming = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/modules/instagram/process-incoming", () => ({ processIncomingInstagram: processIncoming }));

beforeEach(() => {
  vi.stubEnv("INSTAGRAM_APP_ID", "1234567890");
  vi.stubEnv("INSTAGRAM_APP_SECRET", SECRET);
  vi.stubEnv("INSTAGRAM_WEBHOOK_VERIFY_TOKEN", VERIFY);
  vi.stubEnv("NEXTAUTH_URL", "https://app.fechai.test");
  vi.stubEnv("ENCRYPTION_KEY", "k".repeat(40));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const sign = (body: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

describe("config e assinatura", () => {
  it("devolve null sem variáveis ou com verify token curto", async () => {
    const { instagramAppConfig } = await import("@/modules/instagram/config");
    expect(instagramAppConfig()?.redirectUri).toBe("https://app.fechai.test/api/integrations/instagram/callback");
    vi.stubEnv("INSTAGRAM_WEBHOOK_VERIFY_TOKEN", "curto");
    expect(instagramAppConfig()).toBeNull();
  });
  it("recusa origem http", async () => {
    const { instagramAppConfig } = await import("@/modules/instagram/config");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3001");
    expect(instagramAppConfig()).toBeNull();
  });
  it("aceita assinatura válida e recusa inválida, ausente e malformada", async () => {
    const { verifyInstagramSignature } = await import("@/modules/instagram/config");
    const body = '{"object":"instagram"}';
    expect(verifyInstagramSignature(body, sign(body))).toBe(true);
    expect(verifyInstagramSignature(body, sign(body, "outro".repeat(8)))).toBe(false);
    expect(verifyInstagramSignature(body + " ", sign(body))).toBe(false);
    expect(verifyInstagramSignature(body, null)).toBe(false);
    expect(verifyInstagramSignature(body, "sha256=zz")).toBe(false);
    expect(verifyInstagramSignature(body, sign(body).replace("sha256=", ""))).toBe(false);
  });
});

describe("webhook", () => {
  it("responde o handshake só com o token correto", async () => {
    const { GET } = await import("@/app/api/webhooks/instagram/route");
    const ok = await GET(new Request(`https://x/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=abc123`));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("abc123");
    const bad = await GET(new Request("https://x/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=abc"));
    expect(bad.status).toBe(403);
  });
  it("401 para assinatura inválida, sem processar", async () => {
    const { POST } = await import("@/app/api/webhooks/instagram/route");
    const body = JSON.stringify({ object: "instagram", entry: [] });
    const res = await POST(new Request("https://x/api/webhooks/instagram", { method: "POST", body, headers: { "x-hub-signature-256": "sha256=" + "0".repeat(64) } }));
    expect(res.status).toBe(401);
    expect(processIncoming).not.toHaveBeenCalled();
  });
});

describe("mapeamento de erros", () => {
  it("classifica janela, token, limite e resto", async () => {
    const { classifyInstagramError } = await import("@/modules/instagram/graph");
    expect(classifyInstagramError(400, { error: { code: 10, error_subcode: 2534022, message: "x" } })).toBe("window");
    expect(classifyInstagramError(400, { error: { code: 100, message: "This message is sent outside of allowed window." } })).toBe("window");
    expect(classifyInstagramError(400, { error: { code: 190, message: "x" } })).toBe("token");
    for (const code of [4, 17, 32, 613]) expect(classifyInstagramError(400, { error: { code } })).toBe("rate");
    expect(classifyInstagramError(500, { error: { code: 1 } })).toBe("other");
  });
  it("sendInstagramText mapeia o erro sem expor o token", async () => {
    const { sendInstagramText } = await import("@/modules/instagram/graph");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: 10, error_subcode: 2534022, message: "TOKEN-SECRETO" } }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendInstagramText({ igUserId: "17841400000000", accessToken: "TOKEN-SECRETO" }, "99999999", "oi");
    expect(result).toMatchObject({ ok: false, code: "window" });
    expect(JSON.stringify(result)).not.toContain("TOKEN-SECRETO");
  });
  it("envia o corpo esperado e devolve o id", async () => {
    const { sendInstagramText } = await import("@/modules/instagram/graph");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message_id: "mid.1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendInstagramText({ igUserId: "17841400000000", accessToken: "t" }, "99999999", "olá");
    expect(result).toEqual({ ok: true, messageId: "mid.1" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/17841400000000/messages");
    expect(JSON.parse(String(init.body))).toEqual({ recipient: { id: "99999999" }, message: { text: "olá" } });
  });
});

describe("divisão de texto longo", () => {
  it("mantém texto curto inteiro e divide o longo em até 1000 bytes", async () => {
    const { splitInstagramText } = await import("@/modules/instagram/graph");
    expect(splitInstagramText("oi")).toEqual(["oi"]);
    const long = Array.from({ length: 60 }, (_, i) => `Frase número ${i} com acentuação é ção.`).join(" ");
    const parts = splitInstagramText(long);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(1000);
    const tudo = "ã".repeat(2000);
    for (const p of splitInstagramText(tudo)) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(1000);
    expect(splitInstagramText(tudo).join("")).toBe(tudo);
  });
  it("só é ok se todas as partes saírem", async () => {
    const { sendInstagramText } = await import("@/modules/instagram/graph");
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++n === 2 ? new Response(JSON.stringify({ error: { code: 4 } }), { status: 400 }) : new Response(JSON.stringify({ message_id: "m" }), { status: 200 }))));
    const long = Array.from({ length: 40 }, () => "Parágrafo com algum texto razoável aqui.").join("\n\n");
    expect(await sendInstagramText({ igUserId: "17841400000000", accessToken: "t" }, "99999999", long)).toMatchObject({ ok: false, code: "rate" });
  });
});

describe("estado assinado", () => {
  const data = { tenantId: "t1", userId: "u1", unitId: "unit1" };
  it("aceita estado válido", async () => {
    const { signInstagramState, readInstagramState } = await import("@/modules/instagram/connection");
    expect(readInstagramState(SECRET, signInstagramState(SECRET, data))).toEqual(data);
  });
  it("recusa expirado, adulterado e de outro segredo", async () => {
    const { signInstagramState, readInstagramState } = await import("@/modules/instagram/connection");
    const state = signInstagramState(SECRET, data, Date.now() - 11 * 60 * 1000);
    expect(readInstagramState(SECRET, state)).toBeNull();
    const fresh = signInstagramState(SECRET, data);
    const [payload, sig] = fresh.split(".");
    const forged = Buffer.from(JSON.stringify({ t: "outra", u: "u1", n: null, e: Date.now() + 1e6 })).toString("base64url");
    expect(readInstagramState(SECRET, `${forged}.${sig}`)).toBeNull();
    expect(readInstagramState("x".repeat(32), fresh)).toBeNull();
    expect(readInstagramState(SECRET, payload)).toBeNull();
    expect(readInstagramState(SECRET, "lixo")).toBeNull();
  });
  it("a URL de autorização leva escopos, redirect e force_reauth", async () => {
    const { buildInstagramAuthUrl } = await import("@/modules/instagram/connection");
    const url = new URL(buildInstagramAuthUrl({ tenantId: "t1", userId: "u1" }));
    expect(url.origin + url.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(url.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_messages");
    expect(url.searchParams.get("force_reauth")).toBe("true");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.fechai.test/api/integrations/instagram/callback");
  });
});

describe("status", () => {
  it("nunca expõe o token e pede select explícito", async () => {
    const { getInstagramStatus } = await import("@/modules/instagram/connection");
    prismaMock.instagramConnection.findFirst.mockResolvedValue({ id: "c1", status: "connected", igUserId: "1" });
    await getInstagramStatus("t1");
    const args = prismaMock.instagramConnection.findFirst.mock.calls[0][0] as { select: Record<string, boolean>; where: { tenantId: string } };
    expect(args.where.tenantId).toBe("t1");
    expect(args.select).toBeDefined();
    expect(Object.keys(args.select).join()).not.toMatch(/token(?!ExpiresAt)/i);
    expect(args.select.accessTokenEncrypted).toBeUndefined();
  });
});
