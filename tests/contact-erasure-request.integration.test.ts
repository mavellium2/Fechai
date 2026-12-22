import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { migratedVoicePath, voiceFolder } from "@/lib/voice-path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

vi.mock("@/auth", () => ({ auth: async () => null }));
const remote = vi.hoisted(() => ({ audio: vi.fn(), google: vi.fn() }));
vi.mock("@/modules/voice/storage", async (original) => ({
  ...await original<typeof import("@/modules/voice/storage")>(), deleteVoiceObject: remote.audio,
}));
vi.mock("@/modules/scheduling/google", async (original) => ({
  ...await original<typeof import("@/modules/scheduling/google")>(), deleteEventFromGoogle: remote.google,
}));
vi.mock("@/lib/request-context", () => ({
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

  async function approve(owner: Member, leadId: string) {
    const { tenantId } = owner;
    const request = await service.requestContactErasure(tenantId, owner, leadId, { reason: "TITULAR", confirmed: true });
    if (!request.ok) throw new Error("O protocolo sintético não foi registrado.");
    const confirmation = { protocol: request.protocol, reference: "PRIV-442", confirmed: true, suppress: false };
    expect(await service.reviewContactErasure(tenantId, owner, leadId, {
      ...confirmation, revision: 0, decision: "APPROVE", returnReason: null,
    })).toEqual({ ok: true });
    return { ...confirmation, revision: 1 };
  }

  it("exige aprovação operacional e revisão atual e preserva a consulta de terceiros", async () => {
    const { executeContactErasure } = await import("@/modules/contacts/privacy-erasure");
    const owner = await account();
    const { tenantId } = owner;
    const lead = await db.lead.create({ data: { tenantId, phone: "5511920003933", name: "Titular" } });
    await db.appointment.create({ data: {
      tenantId, leadId: lead.id, title: "Terceiro", patientName: "Outra pessoa", startsAt: new Date(0), endsAt: new Date(1),
    } });
    const input = await approve(owner, lead.id);
    vi.stubEnv("LGPD_ERASURE_APPROVALS", "[]");
    vi.stubEnv("LGPD_SUPPRESSION_KEY", randomUUID());
    expect(await executeContactErasure(tenantId, owner, lead.id, input)).toMatchObject({ ok: false, error: expect.stringContaining("política") });
    vi.stubEnv("LGPD_ERASURE_APPROVALS", JSON.stringify([{ tenantId, decision: "POL-1" }]));
    for (const wrong of [{ revision: 0 }, { reference: "PRIV-440" }, { confirmed: false }]) {
      expect(await executeContactErasure(tenantId, owner, lead.id, { ...input, ...wrong })).toMatchObject({ ok: false });
    }
    expect(await executeContactErasure(tenantId, { ...owner, impersonating: true }, lead.id, input)).toMatchObject({ ok: false });
    expect(await executeContactErasure(tenantId, owner, lead.id, input)).toMatchObject({ ok: false, error: expect.stringContaining("terceiros") });
    expect(await db.appointment.count({ where: { tenantId, leadId: lead.id } })).toBe(1);
    expect(await db.lead.count({ where: { tenantId, id: lead.id } })).toBe(1);
    expect(await db.contactErasureDelivery.count({ where: { tenantId } })).toBe(0);
  }, 30_000);

  it("elimina telefone, conteúdo, filas e vínculos, preserva agregados e retoma apenas o áudio pendente", async () => {
    const { executeContactErasure } = await import("@/modules/contacts/privacy-erasure");
    const { processErasureDelivery, confirmManualErasure } = await import("@/modules/contacts/privacy-erasure-delivery");
    const { loadApprovedReport } = await import("@/modules/reports/monthly");
    const { isContactSuppressed } = await import("@/modules/whatsapp/contact-suppression");
    const [owner, other] = await Promise.all([account(), account()]);
    const { tenantId } = owner;
    const phone = "5511998612374";
    const name = "Pessoa Sintética do Protocolo";
    vi.stubEnv("LGPD_ERASURE_APPROVALS", JSON.stringify([{ tenantId, decision: "POL-1" }]));
    vi.stubEnv("LGPD_SUPPRESSION_KEY", randomUUID());
    vi.stubEnv("ENCRYPTION_KEY", randomUUID());
    const lead = await db.lead.create({ data: { tenantId, phone, name, optOutAt: new Date() } });
    const sibling = await db.lead.create({ data: { tenantId, phone: "5511998612373", name: "Nome mantido" } });
    const conversation = await db.conversation.create({ data: { tenantId, leadId: lead.id, summary: phone } });
    const conversationId = conversation.id;
    const audioUrl = "private:" + voiceFolder(tenantId, conversationId) + "arquivo.ogg";
    await db.message.create({ data: { conversationId, role: "user", content: phone, audioUrl } });
    await db.satisfactionSurvey.create({ data: { tenantId, conversationId, provider: "meta", status: "sent", comment: phone, commentAudioUrl: audioUrl } });
    await db.conversationInsight.create({ data: { tenantId, conversationId, firstQuestionText: phone } });
    const appointment = await db.appointment.create({ data: {
      tenantId, conversationId, leadId: lead.id, title: phone, startsAt: new Date(0), endsAt: new Date(1), patientName: name,
      googleEventId: "evento-exclusivo", clinicorpAppointmentId: "128",
    } });
    await db.calendarIntegration.create({ data: {
      tenantId, accountEmail: "agenda@example.test", accessToken: "sintetico", expiresAt: new Date(),
    } });
    await db.reminderDispatch.create({ data: {
      tenantId, sourceKey: "clinicorp:128", startsAt: new Date(0), minutesBefore: 60, reason: phone,
    } });
    await db.broadcastCampaign.create({ data: {
      tenantId, name: "Campanha", phoneNumberId: "123", template: {}, recipients: { create: { phone, row: 1, parameters: {}, content: phone } },
    } });
    await db.broadcastReceipt.create({ data: { tenantId, recipientPhone: phone, phoneNumberId: "123", messageId: "m1", status: "sent", occurredAt: new Date() } });
    await db.bitrixSyncJob.create({ data: { tenantId, connectionKey: "teste", kind: "lead", entityId: lead.id, payload: { phone }, fingerprint: "teste" } });
    const month = "2025-01";
    const snapshot = { month, version: 1, total: 17, evidence: { leads: [
      { leadId: lead.id, conversationId, name, phone, appointmentId: appointment.id },
      { leadId: sibling.id, name: sibling.name, phone: sibling.phone },
    ] } };
    await db.monthlyRoiReport.create({ data: {
      tenantId, month, assumptions: {}, status: "ready", snapshot, highlights: "Em 2025, telefone " + phone + " e contato 5511998612373.",
      versions: { create: { tenantId, version: 1, snapshot, contentHash: "antigo" } },
    } });
    await db.patient.create({ data: { tenantId, leadId: lead.id, externalProvider: "clinicorp", externalId: "9", name, email: phone } });
    const relative = await db.clinicorpRecord.create({ data: {
      tenantId, leadId: lead.id, kind: "consulta", externalId: "128", happenedAt: new Date(0), title: phone, patientName: "Parente", status: "realizada",
    } });
    const input = await approve(owner, lead.id);
    // O histórico de outra pessoa do mesmo número impede a eliminação automática.
    expect(await executeContactErasure(tenantId, owner, lead.id, input)).toMatchObject({ ok: false, error: expect.stringContaining("terceiros") });
    await db.clinicorpRecord.update({ where: { id: relative.id, tenantId }, data: { patientName: name } });
    remote.audio.mockResolvedValueOnce(false).mockResolvedValue(true);
    remote.google.mockResolvedValue(true);
    expect(await executeContactErasure(tenantId, owner, lead.id, input)).toEqual({ ok: true });
    expect(await isContactSuppressed(db, tenantId, phone)).toBe(true);
    expect(await db.lead.findFirst({ where: { tenantId, id: sibling.id } })).toEqual(sibling);
    const report = await loadApprovedReport(tenantId, month);
    expect(report).toMatchObject({ total: 17 });
    expect(JSON.stringify(report)).toContain(sibling.phone);
    expect(JSON.stringify(report)).not.toContain(name);
    expect(JSON.stringify(report)).not.toContain(lead.id);
    const stored = await db.monthlyRoiReport.findFirstOrThrow({ where: { tenantId, month }, include: { versions: true } });
    expect(stored.highlights).toBe("Em 2025, telefone [removido] e contato 5511998612373.");
    expect(stored.versions[0].snapshot).toEqual(stored.snapshot);
    expect(stored.versions[0].contentHash).not.toBe("antigo");
    const current = await db.contactErasureDelivery.findFirst({ where: { tenantId, protocol: input.protocol } });
    expect(current).toMatchObject({ pending: ["Bunny"], manual: expect.arrayContaining(["Clinicorp", "WhatsApp"]) });
    expect(current?.encrypted).toMatch(/^v1:/);
    expect(JSON.stringify(current)).not.toContain(audioUrl);
    expect(await confirmManualErasure(tenantId, owner, input.protocol)).toBe(false);
    expect(await processErasureDelivery(tenantId, other, input.protocol)).toBe(false);
    expect(await processErasureDelivery(tenantId, owner, input.protocol)).toBe(true);
    expect(remote.audio).toHaveBeenCalledTimes(2);
    expect(remote.google).toHaveBeenCalledTimes(1);
    expect(await confirmManualErasure(tenantId, owner, input.protocol)).toBe(true);
    expect(await db.contactErasureDelivery.count({ where: { tenantId } })).toBe(0);
    expect(await db.auditLog.count({ where: { tenantId, event: "privacy.contact_erased", targetId: input.protocol } })).toBe(1);
    // O nome da tabela vem exclusivamente do schema compilado do Prisma.
    for (const model of Prisma.dmmf.datamodel.models) {
      const table = Prisma.raw('"' + (model.dbName ?? model.name).replaceAll('"', '""') + '"');
      const hits = await db.$queryRaw`SELECT 1 FROM ${table} AS linha WHERE strpos(to_jsonb(linha)::text, ${phone}) > 0 LIMIT 1`;
      expect(hits, model.name).toEqual([]);
    }
  }, 30_000);

  it("preserva o áudio compartilhado e desfaz a eliminação inteira se a gravação na trilha falhar", async () => {
    const { executeContactErasure } = await import("@/modules/contacts/privacy-erasure");
    const audit = await import("@/modules/audit/log");
    const owner = await account();
    const { tenantId } = owner;
    vi.stubEnv("LGPD_ERASURE_APPROVALS", JSON.stringify([{ tenantId, decision: "POL-2" }]));
    vi.stubEnv("LGPD_SUPPRESSION_KEY", randomUUID());
    vi.stubEnv("ENCRYPTION_KEY", randomUUID());
    const first = await db.lead.create({ data: { tenantId, phone: "5511950068461" } });
    const second = await db.lead.create({ data: { tenantId, phone: "5511950068462" } });
    const original = await db.conversation.create({ data: { tenantId, leadId: first.id } });
    const other = await db.conversation.create({ data: { tenantId, leadId: second.id } });
    const audioUrl = "private:" + voiceFolder(tenantId, original.id) + "compartilhado.ogg";
    await db.message.createMany({ data: [original, other].map(({ id }) => ({ conversationId: id, role: "user", content: "teste", audioUrl })) });
    const input = { ...await approve(owner, first.id), suppress: true };
    remote.audio.mockClear();
    expect(await executeContactErasure(tenantId, owner, first.id, input)).toMatchObject({ ok: false, error: expect.stringContaining("terceiros") });
    await db.message.updateMany({ where: { conversation: { tenantId }, conversationId: other.id }, data: { audioUrl: null } });
    const fail = vi.spyOn(audit, "tryRecordAudit").mockResolvedValueOnce(false);
    try {
      expect(await executeContactErasure(tenantId, owner, first.id, input)).toMatchObject({ ok: false });
      expect(fail).toHaveBeenCalledOnce();
    } finally {
      fail.mockRestore();
    }
    expect(remote.audio).not.toHaveBeenCalled();
    expect(await db.lead.count({ where: { tenantId } })).toBe(2);
    expect(await db.contactErasureDelivery.count({ where: { tenantId } })).toBe(0);
    expect(await db.whatsappBlockedNumber.count({ where: { tenantId } })).toBe(0);
    expect(await db.message.count({ where: { conversation: { tenantId }, audioUrl } })).toBe(1);
  }, 30_000);

  it("confere as duas origens privadas e só aceita a URL legada canônica", async () => {
    const { executeContactErasure } = await import("@/modules/contacts/privacy-erasure");
    const owner = await account();
    const { tenantId } = owner;
    vi.stubEnv("LGPD_ERASURE_APPROVALS", JSON.stringify([{ tenantId, decision: "POL-3" }]));
    vi.stubEnv("LGPD_SUPPRESSION_KEY", randomUUID());
    vi.stubEnv("ENCRYPTION_KEY", randomUUID());
    vi.stubEnv("BUNNY_PULL_ZONE", "cdn.example.test");
    for (const legacy of [false, true]) {
      const lead = await db.lead.create({ data: { tenantId, phone: legacy ? "5511944412374" : "5511944412375" } });
      const { id: conversationId } = await db.conversation.create({ data: { tenantId, leadId: lead.id } });
      const path = `voz/${tenantId}/${conversationId}/teste.ogg`;
      const oldUrl = "https://cdn.example.test/" + path;
      const references = ["private:" + path, "private:" + migratedVoicePath(path)];
      if (legacy) references.push(oldUrl.replace("teste.ogg", "%74este.ogg"));
      await db.message.createMany({ data: references.map((audioUrl) => ({ conversationId, role: "user", content: "teste", audioUrl })) });
      const input = await approve(owner, lead.id);
      remote.audio.mockClear().mockResolvedValue(true);
      if (legacy) {
        expect(await executeContactErasure(tenantId, owner, lead.id, input)).toMatchObject({ ok: false });
        expect(remote.audio).not.toHaveBeenCalled();
        expect(await db.lead.count({ where: { tenantId, id: lead.id } })).toBe(1);
        await db.message.updateMany({ where: { conversation: { tenantId }, conversationId, audioUrl: references[2] }, data: { audioUrl: oldUrl } });
      }
      expect(await executeContactErasure(tenantId, owner, lead.id, input)).toEqual({ ok: true });
      expect(remote.audio.mock.calls.map(([task]) => task.reference).sort()).toEqual(legacy ? [oldUrl] : references.sort());
    }
  }, 30_000);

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
