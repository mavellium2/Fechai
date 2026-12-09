import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@/modules/auth/attempts", () => ({
  requestContext: async () => ({ ip: "192.0.2.15", userAgent: null }),
}));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("pedidos de eliminação no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let service: typeof import("@/modules/contacts/privacy-erasure-request");
  const tenantIds: string[] = [];

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (local.includes(app.hostname) && (app.port || "5432") === (test.port || "5432") && app.pathname === test.pathname) {
        throw new Error("O banco de teste deve ser separado de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    db = (await import("@/lib/prisma")).prisma;
    service = await import("@/modules/contacts/privacy-erasure-request");
  }, 30_000);

  afterAll(async () => {
    try {
      if (tenantIds.length) await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function account(): Promise<Member> {
    const { id: tenantId } = await db.tenant.create({ data: { name: "Clínica sintética de privacidade" } });
    tenantIds.push(tenantId);
    const { id: userId } = await db.user.create({
      data: { tenantId, email: `${randomUUID()}@example.test`, teamRole: "OWNER" },
    });
    return { tenantId, userId, actorUserId: userId, teamRole: "OWNER", impersonating: false };
  }

  it("isola contas e unidades e grava um único protocolo auditado sem alterar o contato", async () => {
    const [owner, other] = await Promise.all([account(), account()]);
    const { tenantId } = owner;
    const phone = "5511920002999";
    const name = "Contato sintético";
    const [target, outsider, unit] = await Promise.all([
      db.lead.create({ data: { tenantId, name, phone } }),
      db.lead.create({ data: { tenantId: other.tenantId, phone } }),
      db.unit.create({ data: { tenantId, name: "Filial sintética" } }),
    ]);
    const staff = await db.user.create({
      data: {
        tenantId, email: `${randomUUID()}@example.test`, teamRole: "AGENT",
        extraPermissions: ["pacientes:lgpd"],
      },
    });
    await db.userUnit.create({ data: { tenantId, userId: staff.id, unitId: unit.id } });
    const scoped: Member = {
      ...owner, userId: staff.id, actorUserId: staff.id, teamRole: "AGENT",
      extraPermissions: ["pacientes:lgpd"],
    };
    const input = { reason: "TITULAR", confirmed: true };
    await expect(service.requestContactErasure(tenantId, owner, outsider.id, input)).resolves.toMatchObject({ ok: false });
    await expect(service.requestContactErasure(tenantId, scoped, target.id, input)).resolves.toMatchObject({ ok: false });

    const requests = await Promise.all([
      service.requestContactErasure(tenantId, owner, target.id, input),
      service.requestContactErasure(tenantId, owner, target.id, input),
    ]);
    const request = requests[0];
    expect(request).toMatchObject({ ok: true });
    expect(requests[1]).toEqual(request);
    if (!request.ok) throw new Error("O protocolo sintético não foi registrado.");
    await expect(service.loadContactErasureRequest(tenantId, owner, target.id)).resolves.toMatchObject({
      protocol: request.protocol, reason: "TITULAR", requestedAt: expect.any(Date),
    });
    await expect(service.loadContactErasureRequest(tenantId, scoped, target.id)).resolves.toBeNull();
    await expect(service.loadContactErasureRequest(other.tenantId, other, target.id)).resolves.toBeNull();
    const audits = await db.auditLog.findMany({ where: { tenantId, event: "privacy.contact_erasure_requested" } });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ targetId: request.protocol, meta: { reason: "TITULAR" } });
    expect(JSON.stringify(audits)).not.toContain(target.id);
    expect(JSON.stringify(audits)).not.toContain(name);
    expect(JSON.stringify(audits)).not.toContain(phone);
    expect(await db.lead.findFirst({ where: { tenantId, id: target.id } })).toMatchObject({ name, phone });
  }, 20_000);

  it("registra aprovação, devolução e reapresentação sem executar eliminação", async () => {
    const [owner, outsider] = await Promise.all([account(), account()]);
    const { tenantId } = owner;
    const phone = "5511920003444";
    const name = "Contato sintético da revisão";
    const lead = await db.lead.create({ data: { tenantId, name, phone } });
    const adminUser = await db.user.create({
      data: { tenantId, email: `${randomUUID()}@example.test`, teamRole: "ADMIN" },
    });
    const admin: Member = { ...owner, userId: adminUser.id, actorUserId: adminUser.id, teamRole: "ADMIN" };
    const request = await service.requestContactErasure(tenantId, owner, lead.id, { reason: "TITULAR", confirmed: true });
    if (!request.ok) throw new Error("O protocolo sintético não foi registrado.");
    const { protocol } = request;
    await expect(service.loadContactErasureRequest(tenantId, owner, lead.id)).resolves.toMatchObject({
      protocol, status: "PENDING", revision: 0, reviewedAt: null, reviewReference: null, returnReason: null,
    });

    const approve = { protocol, revision: 0, decision: "APPROVE", reference: "priv-351", returnReason: null, confirmed: true };
    const returned = { protocol, revision: 1, decision: "RETURN_FOR_REVIEW", reference: null, returnReason: "REVOKED", confirmed: true };
    await expect(service.reviewContactErasure(outsider.tenantId, outsider, lead.id, approve)).resolves.toMatchObject({ ok: false });
    await expect(service.reviewContactErasure(tenantId, owner, lead.id, { ...approve, protocol: randomUUID() })).resolves.toMatchObject({ ok: false });

    const approved = await Promise.all([
      service.reviewContactErasure(tenantId, admin, lead.id, approve),
      service.reviewContactErasure(tenantId, admin, lead.id, approve),
    ]);
    expect(approved).toEqual([{ ok: true }, { ok: true }]);
    await expect(service.loadContactErasureRequest(tenantId, owner, lead.id)).resolves.toMatchObject({
      status: "APPROVED", revision: 1, reviewedAt: expect.any(Date), reviewReference: "PRIV-351", returnReason: null,
    });

    const race = await Promise.all([
      service.reviewContactErasure(tenantId, owner, lead.id, returned),
      service.reviewContactErasure(tenantId, admin, lead.id, { ...returned, returnReason: "RETENTION_PENDING" }),
    ]);
    expect(race.filter((result) => result.ok)).toHaveLength(1);
    const winner = race[0].ok ? "REVOKED" : "RETENTION_PENDING";
    await expect(service.loadContactErasureRequest(tenantId, owner, lead.id)).resolves.toMatchObject({
      status: "CHANGES_REQUESTED", revision: 2, reviewReference: null, returnReason: winner,
    });

    await expect(service.reviewContactErasure(tenantId, admin, lead.id, approve)).resolves.toMatchObject({ ok: false });
    await expect(service.requestContactErasure(tenantId, admin, lead.id, { reason: "OUTRO", confirmed: true })).resolves.toEqual(request);
    await expect(service.reviewContactErasure(tenantId, owner, lead.id, { ...approve, revision: 2, reference: "PRIV-352" })).resolves.toEqual({ ok: true });

    const events = await db.auditLog.findMany({
      where: { tenantId, event: "privacy.contact_erasure_reviewed" },
      orderBy: { createdAt: "asc" },
    });
    expect(events).toHaveLength(3);
    expect(events.map((event) => event.meta)).toEqual([
      { fromStatus: "PENDING", status: "APPROVED", reason: null, revision: 1 },
      { fromStatus: "APPROVED", status: "CHANGES_REQUESTED", reason: winner, revision: 2 },
      { fromStatus: "CHANGES_REQUESTED", status: "APPROVED", reason: null, revision: 3 },
    ]);
    expect(events.every((event) => event.targetId === protocol)).toBe(true);
    expect(JSON.stringify(events)).not.toMatch(/PRIV-35[12]|5511920003444|Contato sintético da revisão/);
    expect(await db.lead.findFirst({ where: { tenantId, id: lead.id } })).toEqual(lead);

    await db.user.updateMany({
      where: { tenantId, id: admin.userId },
      data: { teamRole: "AGENT", extraPermissions: ["pacientes:lgpd"] },
    });
    await expect(service.loadContactErasureRequest(tenantId, admin, lead.id)).resolves.toMatchObject({
      status: "APPROVED", revision: 3, reviewReference: null,
    });
    await expect(service.reviewContactErasure(tenantId, admin, lead.id, { ...returned, revision: 3 })).resolves.toMatchObject({ ok: false });
  }, 20_000);
});
