import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";
import { migratedVoicePath, voiceFolder } from "@/lib/voice-path";

vi.mock("@/auth", () => ({ auth: async () => null }));
const removeAudio = vi.hoisted(() => vi.fn<(input: { reference: string }) => Promise<boolean>>());
vi.mock("@/modules/voice/storage", async (original) => ({
  ...await original<typeof import("@/modules/voice/storage")>(),
  deleteVoiceObject: removeAudio,
}));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();
const tenants: string[] = [];

describe.skipIf(!testUrl)("simulação de retenção no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let save: typeof import("@/modules/privacy/retention-policy").saveRetentionPolicy;
  let preview: typeof import("@/modules/privacy/retention-preview").getRetentionPreview;
  let scan: typeof import("../workers/follow-up-worker/retention-preview").scanRetentionPreviews;
  let purge: typeof import("../workers/follow-up-worker/retention-purge").scanRetentionPurges;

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
    ({ scanRetentionPurges: purge } = await import("../workers/follow-up-worker/retention-purge"));
  }, 30_000);

  it("exige aprovação e revisão vigente, retira apenas conteúdo vencido e retenta a mídia sem perder a referência", async () => {
    const [owner, other] = await Promise.all([clinic(), clinic()]);
    const { tenantId } = owner;
    const now = new Date("2027-01-10T14:00:00Z");
    const boundary = new Date("2026-12-11T14:00:00Z");
    const old = new Date("2026-11-01T14:00:00Z");
    const thresholds = { conversationDays: 30, audioDays: 30, auditDays: 30 };
    async function conversation(account: string, phone: string, isTest = false) {
      const lead = await db.lead.create({ data: { tenantId: account, phone, isTest } });
      return db.conversation.create({ data: {
        tenantId: account, leadId: lead.id, isTest, updatedAt: old, summary: "texto antigo",
        variables: { detalhe: "exemplo" }, editedVariables: ["detalhe"], followUpReason: "stop",
      } });
    }
    const [eligible, protectedLead, external, active, review, test] = await Promise.all([
      conversation(tenantId, "5511999990100"), conversation(tenantId, "5511999990101"),
      conversation(other.tenantId, "5511999990102"), conversation(tenantId, "5511999990103"),
      conversation(tenantId, "5511999990104"), conversation(tenantId, "5511999990105", true),
    ]);
    await db.contactErasureRequest.create({ data: { tenantId, leadId: review.leadId, protocol: "fixture", reason: "TITULAR" } });
    const prefix = "private:" + voiceFolder(tenantId, eligible.id);
    const expired = prefix + "expired.ogg";
    const shared = prefix + "shared.ogg";
    const legacy = `voz/${tenantId}/${eligible.id}/legacy.ogg`;
    const activePrefix = "private:" + voiceFolder(tenantId, active.id);
    await db.message.createMany({ data: [
      { conversationId: eligible.id, role: "user", content: "exemplo", audioUrl: expired, createdAt: old, audioSeconds: 25 },
      { conversationId: eligible.id, role: "assistant", content: "exemplo", audioUrl: shared, createdAt: old },
      { conversationId: eligible.id, role: "user", content: "exemplo", audioUrl: "private:" + legacy, createdAt: old },
      { conversationId: external.id, role: "user", content: "recente", audioUrl: "private:" + migratedVoicePath(legacy), createdAt: boundary },
      { conversationId: active.id, role: "user", content: "recente", audioUrl: activePrefix + "boundary.ogg", createdAt: boundary },
      ...[protectedLead, external, active, review, test].map(({ id: conversationId }) => ({
        conversationId, role: "assistant", content: "preservado", createdAt: old,
      })),
    ] });
    await db.satisfactionSurvey.createMany({ data: [
      { tenantId, conversationId: eligible.id, provider: "meta", comment: "exemplo", commentAudioUrl: expired, commentAt: old },
      { tenantId, conversationId: eligible.id, provider: "meta", comment: "recente", commentAudioUrl: shared, commentAt: boundary },
    ] });
    await db.conversationInsight.create({ data: {
      tenantId, conversationId: eligible.id, firstQuestionKey: "price", firstQuestionText: "exemplo", updatedAt: old,
    } });
    const snapshot = { total: 17, evidence: [{ conversationId: eligible.id }] };
    const report = await db.monthlyRoiReport.create({ data: { tenantId, month: "2026-11", status: "ready", assumptions: {}, snapshot } });
    const version = await db.monthlyRoiReportVersion.create({ data: { tenantId, reportId: report.id, version: 1, snapshot, contentHash: "fixture" } });
    const event = await db.auditLog.create({ data: { tenantId, event: "auth.login", kind: "auth", createdAt: old } });
    expect(await save(tenantId, owner, thresholds)).toEqual({ ok: true });
    const policy = { tenantId, revision: 1, decision: "PRIV-42", ...thresholds, exceptLeadIds: [protectedLead.leadId] };
    const config = JSON.stringify({ clinics: [policy] });
    vi.stubEnv("PRIVACY_RETENTION_APPROVALS", config);
    vi.stubEnv("PRIVACY_RETENTION_EXECUTE", "");
    expect(await purge(now)).toMatchObject({ processed: 0 });
    vi.stubEnv("PRIVACY_RETENTION_EXECUTE", "true");
    expect(await purge(now)).toMatchObject({ skipped: 1 });
    expect(await scan(now)).toMatchObject({ recorded: 1, failed: 0 });
    expect(await db.retentionPolicy.findUnique({ where: { tenantId } })).toMatchObject({
      ...thresholds, revision: 1, lastPreviewAt: now,
    });
    vi.stubEnv("PRIVACY_RETENTION_APPROVALS", JSON.stringify({ clinics: [{ ...policy, audioDays: 1 }] }));
    expect(await purge(now)).toMatchObject({ skipped: 1 });
    expect(removeAudio).not.toHaveBeenCalled();
    vi.stubEnv("PRIVACY_RETENTION_APPROVALS", config);
    const audit = await import("@/modules/audit/log");
    const unavailable = vi.spyOn(audit, "tryRecordAudit").mockResolvedValueOnce(false);
    expect(await purge(now)).toMatchObject({ failed: 1 });
    unavailable.mockRestore();
    expect(await db.message.count({ where: { conversationId: eligible.id, content: "exemplo" } })).toBe(3);
    expect(removeAudio).not.toHaveBeenCalled();
    removeAudio.mockResolvedValueOnce(false).mockResolvedValue(true);
    expect(await purge(now)).toMatchObject({ failed: 1 });
    expect(await db.message.count({ where: { conversationId: eligible.id, audioUrl: expired } })).toBe(1);
    expect(await purge(now)).toMatchObject({ failed: 0, processed: 1 });
    expect(await purge(now)).toMatchObject({ failed: 0, processed: 1 });
    expect(removeAudio).toHaveBeenCalledTimes(2);
    expect(removeAudio).toHaveBeenCalledWith({ tenantId, conversationId: eligible.id, reference: expired });
    const purged = await db.conversation.findFirstOrThrow({
      where: { tenantId, id: eligible.id }, include: { messages: true, insight: true, satisfactionSurveys: true },
    });
    expect(purged).toMatchObject({ summary: null, variables: null, editedVariables: [], updatedAt: old, followUpReason: "stop" });
    expect(purged.insight).toMatchObject({ firstQuestionKey: "price", firstQuestionText: null });
    expect(purged.messages.map((message) => message.content)).toEqual(Array(3).fill("[Conteúdo removido por retenção]"));
    expect(purged.messages).toContainEqual(expect.objectContaining({ audioUrl: null, audioSeconds: 25 }));
    expect(purged.messages).toContainEqual(expect.objectContaining({ audioUrl: shared }));
    expect(purged.messages).toContainEqual(expect.objectContaining({ audioUrl: "private:" + legacy }));
    expect(purged.satisfactionSurveys).toContainEqual(expect.objectContaining({ comment: null, commentAudioUrl: null }));
    expect(purged.satisfactionSurveys).toContainEqual(expect.objectContaining({ comment: "recente", commentAudioUrl: shared }));
    expect(await db.message.count({ where: { content: "preservado", conversationId: { in: [protectedLead.id, external.id, active.id, review.id, test.id] } } })).toBe(5);
    expect(await db.monthlyRoiReportVersion.findFirst({ where: { tenantId, id: version.id }, select: { snapshot: true } })).toEqual({ snapshot });
    const { publishedMonthlyMonths } = await import("@/modules/reports/monthly-publication");
    expect(await publishedMonthlyMonths(tenantId)).toEqual(["2026-11"]);
    expect(await db.auditLog.count({ where: { tenantId, id: event.id } })).toBe(1);
    const entries = await db.auditLog.findMany({ where: { tenantId, event: "privacy.retention_purged" }, select: { meta: true } });
    expect(entries).toContainEqual({ meta: expect.objectContaining({ audioObjects: 1, audioReferences: 2 }) });
    expect(entries).toContainEqual({ meta: expect.objectContaining({ conversations: 1, messages: 3, comments: 1, insights: 1 }) });
    expect(JSON.stringify(entries)).not.toMatch(/private:|exemplo|PRIV-42/);
    const { listTenantAuditHistory, tenantAuditScope } = await import("@/modules/audit/tenant-history");
    const history = await listTenantAuditHistory((await tenantAuditScope(owner))!, { evento: "privacy.retention_purged" });
    expect(history.rows.flatMap((row) => row.retentionSummary)).toContain("Arquivos de áudio removidos · 1");
    expect(await save(tenantId, owner, { ...thresholds, conversationDays: 40 })).toEqual({ ok: true });
    await scan(now);
    expect(await purge(now)).toMatchObject({ skipped: 1 });
    vi.stubEnv("PRIVACY_RETENTION_APPROVALS", JSON.stringify({ clinics: [policy, policy] }));
    await expect(purge(now)).rejects.toThrow("configuração de retenção aprovada é inválida");
  }, 30_000);

  it("expurga tentativas de login em lotes apenas com decisão da plataforma", async () => {
    const now = new Date("1900-02-01T00:00:00Z");
    const boundary = new Date("1900-01-02T00:00:00Z");
    const ip = "192.0.2.75";
    const attempts = Array.from({ length: 52 }, (_, index) => ({
      id: randomUUID(), ip, createdAt: index === 0 ? boundary : new Date(+boundary - 1),
    }));
    const ids = attempts.map(({ id }) => id);
    const started = new Date();
    await db.loginAttempt.createMany({ data: attempts });
    try {
      vi.stubEnv("PRIVACY_RETENTION_EXECUTE", "true");
      vi.stubEnv("PRIVACY_RETENTION_APPROVALS", JSON.stringify({ loginAttempts: { days: 30, decision: "PLAT-7" } }));
      expect(await purge(now)).toMatchObject({ failed: 0 });
      expect(await db.loginAttempt.findMany({ where: { id: { in: ids } }, select: { id: true } })).toEqual([{ id: ids[0] }]);
      const events = await db.auditLog.findMany({
        where: { tenantId: null, event: "privacy.login_attempts_purged", createdAt: { gte: started } }, select: { meta: true },
      });
      expect(events).toHaveLength(2);
      expect(events).toContainEqual({ meta: { mode: "purge", loginAttempts: 50 } });
      expect(events).toContainEqual({ meta: { mode: "purge", loginAttempts: 1 } });
    } finally {
      await db.loginAttempt.deleteMany({ where: { id: { in: ids } } });
      await db.auditLog.deleteMany({ where: { tenantId: null, event: "privacy.login_attempts_purged", createdAt: { gte: started } } });
    }
  });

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
