import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyAuditIntegrity, parseAuditAnchor } from "@/modules/audit/integrity";
import { notifyAuditFailure } from "@/modules/audit/alert";
import { recordAudit, tryRecordAudit } from "@/modules/audit/log";

const insert = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/modules/auth/attempts", () => ({ requestContext: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { auditLog: { create: insert } } }));

const fetchMock = vi.fn();
const webhook = "https://alertas.example.test/canal";
let time = 0;

beforeEach(() => {
  time += 600_000;
  vi.useFakeTimers();
  vi.setSystemTime(time);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("AUDIT_ALERT_WEBHOOK_URL", webhook);
  vi.stubGlobal("fetch", fetchMock.mockReset().mockResolvedValue({ ok: true }));
  insert.mockReset().mockRejectedValue(new Error("segredo do banco"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("alertas de auditoria", () => {
  it("avisa sobre falha de escrita sem expor o contexto e limita repetições", async () => {
    const input = { event: "auth.login", actor: { email: "teste@example.test" }, meta: { text: "conteúdo privado" } } as const;
    await expect(recordAudit(input)).resolves.toBeUndefined();
    await expect(tryRecordAudit(input)).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(new URL(webhook), expect.objectContaining({
      method: "POST", redirect: "error",
      body: JSON.stringify({ text: "[Fechai] Falha ao gravar um evento de auditoria." }),
    }));
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/privado|segredo|teste@/);
    vi.advanceTimersByTime(300_000);
    await recordAudit(input);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("isola uma falha do canal e permite nova tentativa após um minuto", async () => {
    fetchMock.mockRejectedValueOnce(new Error("chave do webhook"));
    await expect(notifyAuditFailure("unavailable")).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[audit] canal de alerta indisponível");
    vi.advanceTimersByTime(60_000);
    await notifyAuditFailure("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.stubEnv("AUDIT_ALERT_WEBHOOK_URL", "http://alertas.example.test/canal");
    await notifyAuditFailure("permissions");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("confere a âncora e alerta somente ao detectar divergência", async () => {
    const hash = "a".repeat(64);
    const anchor = parseAuditAnchor(`7:${hash}`)!;
    expect(anchor).toEqual({ sequence: BigInt(7), hash });
    expect(parseAuditAnchor(`0:${hash}`)).toBeNull();
    expect(parseAuditAnchor(`9223372036854775808:${hash}`)).toBeNull();
    const row = {
      ok: true, sealed_count: BigInt(9), legacy_count: BigInt(2),
      head_sequence: BigInt(9), head_hash: hash, invalid_count: BigInt(0),
    };
    const db = { $queryRaw: vi.fn().mockResolvedValueOnce([row]).mockResolvedValueOnce([{ ...row, ok: false, invalid_count: BigInt(1) }]) };
    expect(await verifyAuditIntegrity(db, anchor)).toMatchObject({ integra: true, ancora: `9:${hash}` });
    expect(db.$queryRaw).toHaveBeenCalledWith(expect.anything(), BigInt(7), hash);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await verifyAuditIntegrity(db, anchor)).toMatchObject({ integra: false, inconsistencias: "1" });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][1].body).not.toContain(hash);
  });
});
