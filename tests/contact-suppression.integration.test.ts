import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { blockedCanonicalPhones, isContactSuppressed, preserveContactSuppression } from "@/modules/whatsapp/contact-suppression";
import { recoveryStats } from "@/modules/whatsapp/history-recovery-types";

const url = process.env.CRM_TEST_DATABASE_URL?.trim();
const key = "chave-de-supressao-sintetica-para-integracao";
const phone = "5511987654321";
const alias = "551187654321";

describe.skipIf(!url)("supressão após eliminação no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  const clinics: string[] = [];

  beforeAll(async () => {
    const test = new URL(url!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("A supressão exige um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (local.includes(app.hostname) && (app.port || "5432") === (test.port || "5432") && app.pathname === test.pathname) {
        throw new Error("Use uma base separada da aplicação.");
      }
    }
    vi.stubEnv("DATABASE_URL", url!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    vi.stubEnv("LGPD_SUPPRESSION_KEY", key);
    db = (await import("@/lib/prisma")).prisma;
    for (const name of ["Clínica sintética A", "Clínica sintética B"]) {
      clinics.push((await db.tenant.create({ data: { name } })).id);
    }
  }, 30_000);

  afterAll(async () => {
    try {
      if (clinics.length) await db.tenant.deleteMany({ where: { id: { in: clinics } } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  it("converte o bloqueio existente, preserva aliases e impede reimportação sem expor o telefone", async () => {
    const [tenantId, other] = clinics;
    await db.whatsappBlockedNumber.create({ data: { tenantId, phone: "1187654321", label: "Rótulo reservado" } });
    await db.$transaction(async (tx) => {
      expect(await preserveContactSuppression(tx, tenantId, phone, false)).toBe(true);
      expect(await preserveContactSuppression(tx, tenantId, alias, true)).toBe(true);
    });
    const { isPhoneBlocked, listBlockedNumbers } = await import("@/modules/whatsapp/blocklist");
    expect(await isPhoneBlocked(tenantId, alias)).toBe(true);
    expect(await isPhoneBlocked(other, phone)).toBe(false);
    expect(await isPhoneBlocked(tenantId, "5511987654322")).toBe(false);
    expect(await listBlockedNumbers(tenantId)).toEqual([]);
    expect(await blockedCanonicalPhones(db, tenantId, [phone, alias, "5511987654322"])).toEqual(new Set(["1187654321"]));
    const rows = await db.whatsappBlockedNumber.findMany({ where: { tenantId } });
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toMatch(/1187654321|11987654321|Rótulo reservado/);

    const { importHistoryMessages } = await import("@/modules/whatsapp/history-recovery-import");
    const stats = recoveryStats();
    await db.$transaction((tx) => importHistoryMessages(tx, tenantId, [{
      sourceId: "fixture", id: "fixture", text: "Texto sintético", phone: alias,
      fromMe: false, at: new Date(), mediaWithoutFile: false,
    }], stats, new Date()));
    expect(stats.blocked).toBe(1);
    expect(await db.lead.count({ where: { tenantId } })).toBe(0);

    vi.stubEnv("LGPD_SUPPRESSION_KEY", "outra-chave-de-supressao-apenas-para-este-teste");
    await expect(isContactSuppressed(db, tenantId, phone)).rejects.toThrow("chave de supressão");
    expect(await isPhoneBlocked(tenantId, phone)).toBe(true);
    vi.stubEnv("LGPD_SUPPRESSION_KEY", "");
    await expect(blockedCanonicalPhones(db, tenantId, [phone])).rejects.toThrow("supressão");
    vi.stubEnv("LGPD_SUPPRESSION_KEY", key);
  });

  it("reverte a marca com a transação e guarda um pedido novo só quando confirmado", async () => {
    const tenantId = clinics[1];
    await expect(db.$transaction(async (tx) => {
      await preserveContactSuppression(tx, tenantId, phone, true);
      throw new Error("rollback sintético");
    })).rejects.toThrow("rollback sintético");
    expect(await db.whatsappBlockedNumber.count({ where: { tenantId } })).toBe(0);
    expect(await db.$transaction((tx) => preserveContactSuppression(tx, tenantId, phone, false))).toBe(false);
    expect(await db.$transaction((tx) => preserveContactSuppression(tx, tenantId, phone, true))).toBe(true);
    expect(await isContactSuppressed(db, tenantId, alias)).toBe(true);
  });
});
