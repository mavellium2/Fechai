import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

vi.mock("@/auth", () => ({ auth: async () => null }));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();
const tenants: string[] = [];

describe.skipIf(!testUrl)("simulação de retenção no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let save: typeof import("@/modules/privacy/retention-policy").saveRetentionPolicy;
  let preview: typeof import("@/modules/privacy/retention-preview").getRetentionPreview;
  let scan: typeof import("../workers/follow-up-worker/retention-preview").scanRetentionPreviews;

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const loopback = ["localhost", "127.0.0.1", "[::1]"];
    if (!loopback.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("Use um PostgreSQL temporário de teste em loopback.");
    }
    const live = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
    if (live && loopback.includes(live.hostname) && (live.port || "5432") === (test.port || "5432") && live.pathname === test.pathname) {
      throw new Error("O banco de teste precisa ser separado de DATABASE_URL.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    const { systemClient } = await import("@/lib/tenant-scope");
    db = systemClient((await import("@/lib/prisma")).prisma, "fixtures sintéticas de retenção");
    ({ getRetentionPreview: preview } = await import("@/modules/privacy/retention-preview"));
    ({ saveRetentionPolicy: save } = await import("@/modules/privacy/retention-policy"));
    ({ scanRetentionPreviews: scan } = await import("../workers/follow-up-worker/retention-preview"));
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

  async function clinic() {
    const { id: tenantId } = await db.tenant.create({ data: { name: "Conta sintética", status: "active" } });
    tenants.push(tenantId);
    const { id } = await db.user.create({
      data: { tenantId, email: randomUUID() + "@example.test", passwordHash: "fixture", teamRole: "OWNER" },
    });
    return { tenantId, userId: id, actorUserId: id, impersonating: false, teamRole: "OWNER" } satisfies Member;
  }

  it("respeita prazos e escopo, audita uma vez ao dia e preserva todos os dados", async () => {
    const [owner, other] = await Promise.all([clinic(), clinic()]);
    const { tenantId } = owner;
    const now = new Date("2026-12-08T14:00:00Z");
    const boundary = new Date("2026-11-08T14:00:00Z");
    const older = new Date("2026-11-01T14:00:00Z");
    const thresholds = { conversationDays: 30, audioDays: 30, auditDays: 30 };
    const snapshot = { synthetic: true, total: 7 };
    const expected = { conversations: 1, audioReferences: 2, auditEvents: 1, approvedReportVersions: 1 };

    async function conversation(account: string, phone: string, isTest = false) {
      const lead = await db.lead.create({ data: { tenantId: account, phone, isTest } });
      return db.conversation.create({ data: { tenantId: account, leadId: lead.id, isTest, updatedAt: older } });
    }
    const [aged, recentMessage, sandbox, external] = await Promise.all([
      conversation(tenantId, "5511999990100"), conversation(tenantId, "5511999990101"),
      conversation(tenantId, "5511999990102", true), conversation(other.tenantId, "5511999990100"),
    ]);
    await db.message.createMany({ data: [
      { conversationId: aged.id, role: "user", content: "sintético", audioUrl: "private:age", createdAt: older },
      { conversationId: recentMessage.id, role: "user", content: "sintético", audioUrl: "private:boundary", createdAt: boundary },
      { conversationId: sandbox.id, role: "user", content: "sintético", audioUrl: "private:test", createdAt: older },
      { conversationId: external.id, role: "user", content: "sintético", audioUrl: "private:external", createdAt: older },
    ] });
    await db.satisfactionSurvey.create({
      data: { tenantId, conversationId: aged.id, provider: "meta", commentAudioUrl: "private:survey", commentAt: older },
    });
    const report = await db.monthlyRoiReport.create({ data: { tenantId, month: "2026-11", assumptions: {}, snapshot } });
    const version = await db.monthlyRoiReportVersion.create({ data: { tenantId, reportId: report.id, version: 1, snapshot, contentHash: "fixture" } });
    await db.auditLog.createMany({ data: [
      { tenantId, event: "auth.login", kind: "auth", createdAt: older },
      { tenantId, event: "auth.login", kind: "auth", createdAt: boundary },
      { tenantId: other.tenantId, event: "auth.login", kind: "auth", createdAt: older },
    ] });

    await expect(save(tenantId, { ...owner, teamRole: "ADMIN" }, thresholds)).resolves.toMatchObject({ ok: false });
    await expect(save(tenantId, owner, { ...thresholds, auditDays: 0 })).resolves.toMatchObject({ ok: false });
    await expect(save(tenantId, owner, thresholds)).resolves.toEqual({ ok: true });
    await expect(save(tenantId, owner, thresholds)).resolves.toEqual({ ok: true });
    expect(await db.auditLog.count({ where: { tenantId, event: "privacy.retention_policy_saved" } })).toBe(1);
    await expect(preview(tenantId, thresholds, now)).resolves.toEqual(expected);
    await expect(preview(tenantId, { ...thresholds, auditDays: null }, now)).resolves.toMatchObject({ auditEvents: null });

    const results = await Promise.all([scan(now), scan(now)]);
    expect(results.reduce((sum, item) => sum + item.recorded, 0)).toBe(1);
    const audit = await db.auditLog.findMany({ where: { tenantId, event: "privacy.retention_preview_completed" } });
    expect(audit).toHaveLength(1);
    expect(audit[0].meta).toMatchObject({ mode: "preview", day: "2026-12-08", thresholds, ...expected });
    expect(JSON.stringify(audit[0].meta)).not.toContain("private:");
    const { listTenantAuditHistory, tenantAuditScope } = await import("@/modules/audit/tenant-history");
    const history = await listTenantAuditHistory((await tenantAuditScope(owner))!, { evento: "privacy.retention_preview_completed" });
    expect(history.rows[0]?.retentionSummary).toEqual(expect.arrayContaining(["Conversas inativas · 1", "Referências de áudio · 2"]));
    expect(await db.conversation.count({ where: { tenantId } })).toBe(3);
    expect(await db.message.count({ where: { conversation: { tenantId } } })).toBe(3);
    expect(await db.monthlyRoiReportVersion.findFirst({ where: { tenantId, id: version.id }, select: { snapshot: true } })).toEqual({ snapshot });
  }, 30_000);
});
