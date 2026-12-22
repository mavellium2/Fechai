import { randomInt } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";

const dbUrl = process.env.CRM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const redisUrl = process.env.QR_TEST_REDIS_URL;
const local = ["localhost", "127.0.0.1", "[::1]"];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.skipIf(!dbUrl)("ensaio QR no Postgres · banimento, plantão, reserva, Meta e retorno", async () => {
  const url = new URL(dbUrl!);
  if (!local.includes(url.hostname) || !/(^|[_-])(test|teste|lab|sandbox)($|[_-])/i.test(url.pathname.slice(1))) {
    throw new Error("Use um PostgreSQL local de teste.");
  }
  vi.stubEnv("DATABASE_URL", url.href);
  vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
  vi.stubEnv("EVOLUTION_API_URL", "https://qr.invalid");
  vi.stubEnv("EVOLUTION_API_KEY", "simulado");
  vi.stubEnv("EVOLUTION_WEBHOOK_URL", "");
  vi.stubEnv("WHATSAPP_WEBHOOK_SECRET", "teste");
  vi.stubEnv("WHATSAPP_OPS_WEBHOOK", "https://plantao.invalid");
  vi.stubEnv("WHATSAPP_OPS_ESCALATION_WEBHOOK", "https://gestao.invalid");
  vi.stubEnv("WHATSAPP_OPS_EMAIL", "plantao@example.invalid");
  vi.stubEnv("WHATSAPP_OPS_ESCALATION_EMAIL", "gestao@example.invalid");
  vi.stubEnv("RESEND_API_KEY", "simulado");
  vi.stubEnv("MAIL_FROM", "simulado@example.invalid");
  const deliveries: string[] = [];
  let state = "open";
  let failEmail = true;
  vi.stubGlobal("fetch", vi.fn(async (target: string, init: RequestInit) => {
    if (target.includes("/connectionState/")) {
      return Response.json({ instance: { state: target.endsWith("reserva") ? "open" : state } });
    }
    if (target.includes("/fetchInstances")) {
      const name = new URL(target).searchParams.get("instanceName")!;
      return Response.json([{ name, connectionStatus: name.endsWith("reserva") ? "open" : state,
        ownerJid: name.endsWith("reserva") ? "5511000000002@s.whatsapp.net" : "5511000000001@s.whatsapp.net" }]);
    }
    if (target.includes("api.resend.com") && failEmail) return new Response(null, { status: 503 });
    deliveries.push(target + " " + init.body);
    return Response.json({ ok: true });
  }));
  const { prisma } = await import("@/lib/prisma");
  const { scanWhatsappHealth } = await import("@/modules/whatsapp/health");
  const { acknowledgeQrIncident } = await import("@/modules/whatsapp/qr-alerts");
  const { findWhatsappChannel } = await import("@/modules/whatsapp/instances");
  const { POST } = await import("@/app/api/webhooks/whatsapp/route");
  const now = new Date();
  const scan = (minute: number) => scanWhatsappHealth(new Date(+now + minute * 60_000), tenantId);
  const { id: tenantId } = await prisma.tenant.create({
    data: { name: "Clínica de ensaio QR", whatsappHealthAlertAt: now, metaWhatsappEnabled: true },
  });
  try {
    const externalId = "tenant_" + tenantId;
    const line = await prisma.whatsappInstance.create({ data: { tenantId, externalId, status: "connected" } });
    const unit = await prisma.unit.create({ data: { tenantId, name: "Reserva" } });
    const spare = await prisma.whatsappInstance.create({ data: {
      tenantId, unitId: unit.id, externalId: externalId + "_reserva", status: "connected",
    } });
    await scan(0);
    state = "close";
    const response = await POST(new Request("https://app.invalid/api/webhooks/whatsapp", {
      method: "POST", headers: { "x-webhook-secret": "teste" },
      body: JSON.stringify({ event: "connection.update", instance: externalId, data: { state, statusReason: 403 } }),
    }));
    expect(response.status).toBe(200);
    await Promise.all([scan(1), scan(1)]);
    const open = () => prisma.whatsappIncident.findMany({ where: { tenantId, endedAt: null } });
    const incidents = await open();
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({ instanceId: line.id, kind: "banido", qrPhone: "5511000000001", emailAlertAt: null });
    expect(+incidents[0].channelAlertAt! - +now).toBe(60_000);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toContain("Clínica de ensaio QR");
    expect(deliveries[0]).toContain("5511000000001");
    expect(deliveries[0]).toContain("banimento");
    failEmail = false;
    await scan(2);
    expect(deliveries[1]).toContain("plantao@example.invalid");
    expect(await findWhatsappChannel(tenantId, "evolution", line.id)).toBeNull();
    expect((await findWhatsappChannel(tenantId, "evolution", spare.id))?.id).toBe(spare.id);
    const meta = await prisma.whatsappInstance.create({ data: {
      tenantId, provider: "meta", externalId: "meta-lab", status: "connected",
    } });
    expect((await findWhatsappChannel(tenantId, "meta", meta.id))?.id).toBe(meta.id);
    expect(await findWhatsappChannel(tenantId, "evolution", line.id)).toBeNull();
    await scan(30);
    expect(deliveries).toHaveLength(2);
    await scan(31);
    await scan(32);
    expect(deliveries).toHaveLength(4);
    expect(deliveries.join(" ")).toContain("gestao@example.invalid");
    expect(deliveries.join(" ")).toContain("https://gestao.invalid");
    state = "open";
    await scan(33);
    expect(await open()).toHaveLength(0);
    state = "close";
    await scan(34);
    const [next] = await open();
    expect(next.kind).toBe("desconectado");
    expect(await acknowledgeQrIncident("outra", next.id, "admin-teste")).toBe(false);
    expect(await acknowledgeQrIncident(tenantId, next.id, "admin-teste")).toBe(true);
    expect(await acknowledgeQrIncident(tenantId, next.id, "segundo")).toBe(false);
    await scan(65);
    expect(deliveries).toHaveLength(6);
    expect((await open())[0].acknowledgedBy).toBe("admin-teste");
  } finally {
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  }
}, 30_000);

it.skipIf(!redisUrl)("Redis real · concorrência, limite por aparelho, volume de 24 h e resposta livre", async () => {
  const url = new URL(redisUrl!);
  if (!local.includes(url.hostname) || url.pathname !== "/15") throw new Error("Use Redis local de teste no banco 15.");
  vi.stubEnv("REDIS_URL", url.href);
  vi.stubEnv("WHATSAPP_QR_PER_MINUTE", "2");
  vi.stubEnv("WHATSAPP_QR_PER_DAY", "3");
  const { EvolutionProvider } = await import("@/modules/whatsapp/evolution");
  const { redis } = await import("@/lib/redis");
  const qr = new EvolutionProvider();
  const phone = "55110" + randomInt(10000000, 99999999);
  const paired = vi.spyOn(qr, "getConnectedPhone").mockResolvedValue(phone);
  const post = vi.fn(async () => Response.json({ key: { id: "ok" } }));
  vi.stubGlobal("fetch", post);
  const send = () => qr.sendMessage("linha", "5511000000000", "teste");
  try {
    const burst = await Promise.allSettled([send(), send(), send(), send()]);
    expect(burst.filter(r => r.status === "fulfilled")).toHaveLength(2);
    await expect(qr.sendMessage("outra-instancia", "5511000000000", "teste")).rejects.toThrow("minuto");
    vi.stubEnv("WHATSAPP_QR_PER_MINUTE", "5");
    await send();
    await expect(send()).rejects.toThrow("24 horas");
    expect(post).toHaveBeenCalledTimes(3);
    await qr.reply.sendMessage("linha", "5511000000000", "resposta");
    paired.mockResolvedValue(phone + "1");
    await send();
    expect(post).toHaveBeenCalledTimes(5);
  } finally {
    redis.disconnect();
  }
});
