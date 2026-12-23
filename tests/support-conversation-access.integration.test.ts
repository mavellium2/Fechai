import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const supportCookie = vi.hoisted(() => vi.fn());
vi.mock("@/lib/impersonation", () => ({ getSupportAccess: supportCookie }));
vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/request-context", () => ({
  requestContext: async () => ({ ip: "192.0.2.18", userAgent: null }),
}));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("aprovação de conversas de suporte no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let service: typeof import("@/modules/admin/support-conversation-access");
  const tenants: string[] = [];

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (local.includes(app.hostname) && (app.port || "5432") === (test.port || "5432") && app.pathname === test.pathname) {
        throw new Error("A base de teste precisa ser distinta de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    db = (await import("@/lib/prisma")).prisma;
    service = await import("@/modules/admin/support-conversation-access");
  }, 30_000);

  afterAll(async () => {
    try {
      if (tenants.length) await db.tenant.deleteMany({ where: { id: { in: tenants } } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function owner() {
    const tenant = await db.tenant.create({ data: { name: "Clínica sintética de suporte", supportConversationApprovalRequired: true }, select: { id: true } });
    tenants.push(tenant.id);
    return db.user.create({
      data: { tenantId: tenant.id, email: randomUUID() + "@example.test", passwordHash: "fixture", teamRole: "OWNER" },
      select: { id: true, tenantId: true, email: true },
    });
  }

  it("mantém uma aprovação válida, com auditoria, no tenant, ator e chamado autorizados", async () => {
    const [clinicOwner, otherOwner] = await Promise.all([owner(), owner()]);
    const actor = { id: "suporte-" + randomUUID(), email: "suporte@example.test" };
    const scope = {
      tenantId: clinicOwner.tenantId, actorId: actor.id, accessId: randomUUID(),
      ticket: "SEG-19", reason: "Verificar entrega de mensagens sintéticas.",
    };
    supportCookie.mockResolvedValue({ ...scope, expiresAt: new Date(Date.now() + 30 * 60_000) });
    await db.auditLog.create({
      data: {
        tenantId: scope.tenantId, actorId: actor.id, actorRole: "SUPERADMIN", event: "admin.support_access_started",
        kind: "access", targetType: "SupportAccess", targetId: scope.accessId,
        meta: { ticket: scope.ticket, reason: scope.reason },
      },
    });
    expect(await service.hasSupportConversationAccess(scope)).toBe(false);

    const requests = await Promise.all([
      service.requestSupportConversationAccess(actor, scope),
      service.requestSupportConversationAccess(actor, scope),
    ]);
    expect(requests).toEqual(expect.arrayContaining([{ ok: true, created: true }, { ok: true, created: false }]));
    const settings = await service.getSupportConversationSettings(clinicOwner.tenantId);
    expect(settings.required).toBe(true);
    expect(settings.requests).toHaveLength(1);
    const [requested] = settings.requests;
    expect(+requested.expiresAt - +requested.requestedAt).toBe(24 * 60 * 60_000);
    expect(await service.decideSupportConversationAccess(otherOwner, requested.id, "APPROVED")).toMatchObject({ ok: false });
    expect(await service.decideSupportConversationAccess(clinicOwner, requested.id, "APPROVED")).toEqual({ ok: true });

    expect(await service.hasSupportConversationAccess({ ...scope, accessId: randomUUID() })).toBe(true);
    expect(await service.hasSupportConversationAccess({ ...scope, tenantId: otherOwner.tenantId })).toBe(false);
    expect(await service.hasSupportConversationAccess({ ...scope, actorId: "outro-ator" })).toBe(false);
    expect(await service.hasSupportConversationAccess({ ...scope, ticket: "Outro-chamado" })).toBe(false);
    const events = await db.auditLog.findMany({
      where: { tenantId: clinicOwner.tenantId, targetType: "SupportConversationRequest", targetId: requested.id },
      select: { event: true },
    });
    expect(events.map(({ event }) => event).sort()).toEqual(["admin.support_conversations_approved", "admin.support_conversations_requested"]);

    expect(await service.setSupportConversationPolicy(clinicOwner, false)).toEqual({ ok: true });
    expect(await service.hasSupportConversationAccess({ ...scope, ticket: "Outro-chamado" })).toBe(true);
    expect(await service.setSupportConversationPolicy(clinicOwner, true)).toEqual({ ok: true });
    expect(await service.hasSupportConversationAccess(scope)).toBe(false);
    expect(await service.requestSupportConversationAccess(actor, scope)).toEqual({ ok: true, created: true });
    const reopened = (await service.getSupportConversationSettings(clinicOwner.tenantId)).requests[0];
    expect(reopened.id).not.toBe(requested.id);
    expect(await service.decideSupportConversationAccess(clinicOwner, requested.id, "APPROVED")).toMatchObject({ ok: false });
  }, 20_000);
});
