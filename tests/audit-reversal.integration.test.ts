import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("reversão da auditoria no PostgreSQL", () => {
  const tenantIds: string[] = [];
  const actor = { id: "superadmin-teste", email: "auditoria@example.test" };
  let db: typeof import("@/lib/prisma").prisma;
  let revert: typeof import("@/modules/admin/audit-revert").revertAuditLog;
  let list: typeof import("@/modules/admin/audit-query").listAuditLogs;
  let get: typeof import("@/modules/admin/audit-query").getAuditLog;

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const current = new URL(process.env.DATABASE_URL);
      if (local.includes(current.hostname) && (current.port || "5432") === (test.port || "5432") && current.pathname === test.pathname) {
        throw new Error("A base de auditoria deve ser separada de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    const { systemClient } = await import("@/lib/tenant-scope");
    db = systemClient((await import("@/lib/prisma")).prisma, "dados sintéticos do teste de reversão");
    ({ revertAuditLog: revert } = await import("@/modules/admin/audit-revert"));
    ({ listAuditLogs: list, getAuditLog: get } = await import("@/modules/admin/audit-query"));
  }, 30_000);

  afterAll(async () => {
    try {
      if (db) {
        await db.auditLog.deleteMany({ where: { tenantId: { in: tenantIds } } });
        await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
      }
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function tenant() {
    const { id } = await db.tenant.create({ data: { name: "Auditoria sintética " + randomUUID() } });
    tenantIds.push(id);
    return id;
  }

  function event(tenantId: string, targetId: string) {
    return {
      tenantId, targetId, targetType: "Agent", event: "agent.updated", kind: "update",
      revertible: true, before: { name: "Anterior" }, after: { name: "Atual" },
    };
  }

  it("registra somente uma reversão concorrente e preserva a linha original", async () => {
    const tenantId = await tenant();
    const agent = await db.agent.create({ data: { tenantId, name: "Atual" } });
    const original = await db.auditLog.create({ data: event(tenantId, agent.id) });
    const results = await Promise.all([revert(original.id, actor), revert(original.id, actor)]);

    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(await db.agent.findUnique({ where: { id: agent.id, tenantId } })).toMatchObject({ name: "Anterior" });
    expect(await db.auditLog.findUnique({ where: { id: original.id } })).toEqual(original);

    const reversal = await db.auditLog.findUnique({ where: { revertsLogId: original.id } });
    expect(reversal).toMatchObject({ event: "admin.revert", tenantId, actorId: actor.id, targetId: agent.id });
    expect(await get(original.id)).toMatchObject({
      revertLogId: reversal?.id, revertedAt: reversal?.createdAt, revertedByEmail: actor.email,
    });
    expect((await list({ tenantId, onlyRevertible: true })).rows).toEqual([]);
  });

  it("respeita a marca legada e mantém a reversão antiga no painel", async () => {
    const tenantId = await tenant();
    const agent = await db.agent.create({ data: { tenantId, name: "Atual" } });
    const legacy = await db.auditLog.create({ data: {
      ...event(tenantId, agent.id), revertedAt: new Date("2026-12-01T13:00:00Z"),
      revertedByEmail: "legado@example.test", revertLogId: "evento-reversao-legado",
    } });

    expect(await revert(legacy.id, actor)).toMatchObject({ ok: false });
    expect(await get(legacy.id)).toMatchObject({
      revertedAt: legacy.revertedAt, revertedByEmail: legacy.revertedByEmail, revertLogId: legacy.revertLogId,
    });
    expect((await list({ tenantId, onlyRevertible: true })).rows).toEqual([]);
    expect(await db.auditLog.count({ where: { tenantId, event: "admin.revert" } })).toBe(0);
  });

  it("recusa o alvo de outra conta sem criar reversão nem alterar o evento", async () => {
    const [tenantId, otherTenantId] = await Promise.all([tenant(), tenant()]);
    const agent = await db.agent.create({ data: { tenantId: otherTenantId, name: "Atual" } });
    const original = await db.auditLog.create({ data: event(tenantId, agent.id) });

    expect(await revert(original.id, actor)).toMatchObject({ ok: false });
    expect(await db.agent.findUnique({ where: { id: agent.id, tenantId: otherTenantId } })).toMatchObject({ name: "Atual" });
    expect(await db.auditLog.findUnique({ where: { id: original.id } })).toEqual(original);
    expect(await db.auditLog.count({ where: { tenantId, event: "admin.revert" } })).toBe(0);
  });

  it("desfaz a escrita no alvo se o banco recusar a inclusão na trilha", async () => {
    const tenantId = await tenant();
    const agent = await db.agent.create({ data: { tenantId, name: "Atual" } });
    const original = await db.auditLog.create({ data: event(tenantId, agent.id) });
    await db.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT "test_audit_reversal_failure"
      CHECK ("actorEmail" IS DISTINCT FROM 'falha-auditoria@example.test') NOT VALID`;

    try {
      const result = await revert(original.id, { ...actor, email: "falha-auditoria@example.test" });
      expect(result).toMatchObject({ ok: false });
      expect(await db.agent.findUnique({ where: { id: agent.id, tenantId } })).toMatchObject({ name: "Atual" });
      expect(await db.auditLog.findUnique({ where: { id: original.id } })).toEqual(original);
      expect(await db.auditLog.count({ where: { tenantId, event: "admin.revert" } })).toBe(0);
    } finally {
      await db.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT "test_audit_reversal_failure"`;
    }

    expect(await revert(original.id, actor)).toMatchObject({ ok: true });
  });
});
