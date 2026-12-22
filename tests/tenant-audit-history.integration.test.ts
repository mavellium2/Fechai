import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("histórico de auditoria da clínica no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let audit: typeof import("@/modules/audit/tenant-history");
  const tenants: string[] = [];

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const loopback = ["localhost", "127.0.0.1", "[::1]"];
    if (!loopback.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (loopback.includes(app.hostname) && (app.port || "5432") === (test.port || "5432") && app.pathname === test.pathname) {
        throw new Error("A base de teste precisa ser distinta de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    const { systemClient } = await import("@/lib/tenant-scope");
    db = systemClient((await import("@/lib/prisma")).prisma, "dados sintéticos do histórico da clínica");
    audit = await import("@/modules/audit/tenant-history");
  }, 30_000);

  afterAll(async () => {
    try {
      if (db) {
        await db.auditLog.deleteMany({ where: { tenantId: { in: tenants } } });
        await db.tenant.deleteMany({ where: { id: { in: tenants } } });
      }
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function tenant() {
    const { id } = await db.tenant.create({ data: { name: "Auditoria sintética " + randomUUID(), status: "active" } });
    tenants.push(id);
    return id;
  }

  it("isola duas contas, identifica o suporte e limita dados e filtros ao recorte autorizado", async () => {
    const [tenantId, outside] = await Promise.all([tenant(), tenant()]);
    const [actor, allowed, denied] = await Promise.all([
      db.user.create({ data: {
        tenantId, name: "Equipe de teste", email: randomUUID() + "@example.test", passwordHash: "fixture", teamRole: "ADMIN",
      } }),
      db.unit.create({ data: { tenantId, name: "Unidade autorizada" } }),
      db.unit.create({ data: { tenantId, name: "Outra unidade" } }),
    ]);
    await db.userUnit.create({ data: { tenantId, userId: actor.id, unitId: allowed.id } });
    const member: Member = { tenantId, userId: actor.id, actorUserId: actor.id, teamRole: "ADMIN", impersonating: false };
    const createdAt = new Date("2026-12-08T02:59:59.999Z");
    const enabled = { active: true, token: "segredo sintético", name: "paciente sintético" };
    const [unitEvent, message, legacySupport, opened, closed] = Array.from({ length: 5 }, () => randomUUID());
    const supportDetail = { reason: "Verificar disponibilidade da conexão", ticket: "OP-19" };
    await db.auditLog.createMany({ data: [
      { id: unitEvent, tenantId, event: "unit.updated", kind: "update", targetType: "Unit", targetId: allowed.id, actorId: actor.id,
        createdAt, ip: "192.0.2.11", before: { active: false }, after: enabled },
      { id: message, tenantId, event: "conversation.message_sent", kind: "create", actorId: actor.id,
        createdAt, meta: { unitId: allowed.id, message: "mensagem privada sintética" } },
      { id: legacySupport, tenantId, event: "admin.impersonated", kind: "access", actorId: actor.id, actorRole: "SUPERADMIN",
        createdAt, actorEmail: "suporte-privado@example.test", ip: "192.0.2.99", meta: { user: "dado externo sintético" } },
      { id: opened, tenantId, event: "admin.support_access_started", kind: "access", actorRole: "SUPERADMIN",
        createdAt, ip: "192.0.2.99", meta: { ...supportDetail, private: "dado interno sintético" } },
      { id: closed, tenantId, event: "admin.support_access_ended", kind: "access", actorRole: "SUPERADMIN", createdAt },
      { tenantId, event: "admin.support_notice_failed", kind: "access", actorRole: "SUPERADMIN", createdAt },
      { tenantId: outside, event: "admin.support_access_started", kind: "access", actorRole: "SUPERADMIN", createdAt },
      { tenantId, event: "unit.updated", kind: "update", targetType: "Unit", targetId: denied.id, createdAt },
      { tenantId, event: "team.role_changed", kind: "update", meta: { unitId: allowed.id }, createdAt },
      { tenantId, event: "unit.created", kind: "create", targetType: "Unit", targetId: allowed.id, createdAt: new Date(+createdAt + 1) },
      { tenantId: outside, event: "unit.updated", kind: "update", targetType: "Unit", targetId: allowed.id, createdAt },
    ] });
    const scope = (await audit.tenantAuditScope(member))!;
    const date = { de: "2026-12-07", ate: "2026-12-07" };
    const page = await audit.listTenantAuditHistory(scope, date);
    expect(page.rows).toHaveLength(7);
    expect(page.rows).toContainEqual(expect.objectContaining({
      id: legacySupport, actorLabel: "Suporte Mavellium", roleLabel: "Suporte", ip: null,
    }));
    expect(page.rows).toContainEqual(expect.objectContaining({
      id: opened, actorLabel: "Suporte Mavellium", roleLabel: "Suporte", ip: null, supportDetail,
    }));
    expect(page.rows).toContainEqual(expect.objectContaining({
      id: unitEvent, actorLabel: "Equipe de teste", unitLabel: allowed.name,
      changes: [{ field: "Ativo", before: "Não", after: "Sim" }],
    }));
    expect(JSON.stringify(page)).not.toMatch(/sintético|suporte-privado|192\.0\.2\.99/);
    expect((await audit.listTenantAuditHistory(scope, { ...date, pessoa: "suporte" })).rows.map(({ id }) => id).sort())
      .toEqual([legacySupport, opened, closed].sort());
    expect((await audit.listTenantAuditHistory(scope, { ...date, evento: "conversation.message_sent", unidade: allowed.id })).rows.map(({ id }) => id)).toEqual([message]);
    expect(await audit.tenantAuditScope({ ...member, teamRole: "AGENT" })).toBeNull();
    expect(await audit.tenantAuditScope({ ...member, teamRole: "VIEWER" })).toBeNull();
    expect(await audit.tenantAuditScope({ ...member, impersonating: true })).toBeNull();
    const delegated = (await audit.tenantAuditScope({ ...member, teamRole: "AGENT", extraPermissions: ["auditoria:ver"] }))!;
    expect((await audit.listTenantAuditHistory(delegated, date)).rows.map(({ id }) => id).sort()).toEqual([unitEvent, message].sort());
    expect((await audit.listTenantAuditHistory(delegated, { unidade: denied.id })).rows).toEqual([]);
  });

  it("pagina eventos com o mesmo horário sem repetir nem pular linhas", async () => {
    const tenantId = await tenant();
    const member: Member = { tenantId, userId: "fixture", actorUserId: "fixture", teamRole: "OWNER", impersonating: false };
    await db.auditLog.createMany({ data: Array.from({ length: 51 }, () => ({
      tenantId, event: "auth.login", kind: "auth", createdAt: new Date("2026-12-07T15:30:00Z"),
    })) });
    const scope = (await audit.tenantAuditScope(member))!;
    const first = await audit.listTenantAuditHistory(scope, {});
    expect(first.rows).toHaveLength(50);
    expect(first.nextCursor).toBeTruthy();
    const second = await audit.listTenantAuditHistory(scope, audit.tenantAuditFilters({ cursor: first.nextCursor! }));
    expect(second.rows).toHaveLength(1);
    expect(new Set([...first.rows, ...second.rows].map(({ id }) => id)).size).toBe(51);
    expect(second.nextCursor).toBeNull();
  });

  it("identifica a decisão do Dono e mostra a edição justificada sem incluir conteúdo clínico", async () => {
    const tenantId = await tenant();
    const owner = await db.user.create({
      data: { tenantId, name: "Dono da clínica", email: randomUUID() + "@example.test", passwordHash: "fixture", teamRole: "OWNER" },
    });
    const member: Member = { tenantId, userId: owner.id, actorUserId: owner.id, teamRole: "OWNER", impersonating: false };
    const [approvedId, writtenId] = [randomUUID(), randomUUID()];
    const detail = { ticket: "OP-19", reason: "Corrigir nome da clínica solicitado pela equipe" };
    await db.auditLog.createMany({ data: [
      { id: approvedId, tenantId, event: "admin.support_conversations_approved", kind: "access", actorId: owner.id, actorRole: "OWNER" },
      {
        id: writtenId, tenantId, event: "admin.support_clinic_name_updated", kind: "update", actorRole: "SUPERADMIN",
        before: { name: "Clínica anterior", message: "conteúdo privado" }, after: { name: "Clínica nova" }, meta: detail,
      },
    ] });
    const scope = (await audit.tenantAuditScope(member))!;
    const { rows } = await audit.listTenantAuditHistory(scope, {});
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: approvedId, actorLabel: "Dono da clínica" }),
      expect.objectContaining({
        id: writtenId, actorLabel: "Suporte Mavellium", supportDetail: detail,
        changes: [{ field: "Nome da clínica", before: "Clínica anterior", after: "Clínica nova" }],
      }),
    ]));
    expect(JSON.stringify(rows)).not.toContain("conteúdo privado");
  });
});
