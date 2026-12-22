import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("direitos do titular no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let db: typeof import("@/lib/prisma").prisma;
  let prepare: typeof import("@/modules/contacts/privacy-export").prepareContactPrivacyExport;
  let impact: typeof import("@/modules/contacts/privacy-impact").loadContactPrivacyImpact;

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (local.includes(app.hostname) && (app.port || "5432") === (test.port || "5432") && app.pathname === test.pathname) {
        throw new Error("O banco do teste de LGPD deve ser separado de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    ({ prepareContactPrivacyExport: prepare } = await import("@/modules/contacts/privacy-export"));
    ({ loadContactPrivacyImpact: impact } = await import("@/modules/contacts/privacy-impact"));
    const { systemClient } = await import("@/lib/tenant-scope");
    db = systemClient((await import("@/lib/prisma")).prisma, "dados sintéticos do teste de exportação");
  }, 30_000);

  afterAll(async () => {
    try {
      if (db) await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function account() {
    const { id: tenantId } = await db.tenant.create({ data: { name: `Clínica sintética ${randomUUID()}`, status: "active" } });
    tenantIds.push(tenantId);
    const user = await db.user.create({ data: { tenantId, name: "Equipe de teste", email: `${randomUUID()}@example.test`, passwordHash: "teste" } });
    const member: Member = { tenantId, userId: user.id, actorUserId: user.id, impersonating: false, teamRole: "OWNER" };
    return { tenantId, member };
  }

  async function download(tenantId: string, member: Member, leadId: string) {
    const result = await prepare(tenantId, member, leadId);
    if (!result) return null;
    let body = "";
    for await (const chunk of result.chunks()) body += chunk;
    return JSON.parse(body);
  }

  it("respeita duas contas, a unidade do membro e a pessoa atendida", async () => {
    const [clinic, outsider] = await Promise.all([account(), account()]);
    const { tenantId } = clinic;
    const [main, branch] = await Promise.all([
      db.unit.create({ data: { tenantId, name: "Principal de teste", isPrimary: true } }),
      db.unit.create({ data: { tenantId, name: "Filial de teste" } }),
    ]);
    const [channel, subject, outside, internalTest] = await Promise.all([
      db.whatsappInstance.create({ data: { tenantId, unitId: branch.id } }),
      db.lead.create({ data: { tenantId, name: "Pessoa do teste", phone: "5511920002001" } }),
      db.lead.create({ data: { tenantId: outsider.tenantId, name: "Outro titular", phone: "5511920002001" } }),
      db.lead.create({ data: { tenantId, name: "Teste interno", phone: "5511920002002", isTest: true } }),
    ]);
    const onBranch = await db.conversation.create({ data: { tenantId, leadId: subject.id, whatsappInstanceId: channel.id } });
    const otherConversation = await db.conversation.create({ data: { tenantId: outsider.tenantId, leadId: outside.id } });
    await db.message.createMany({ data: [
      { conversationId: onBranch.id, role: "user", content: "texto do titular" },
      { conversationId: onBranch.id, role: "system", content: "texto interno" },
      { conversationId: otherConversation.id, role: "assistant", content: "texto outra conta" },
    ] });
    const startsAt = new Date("2026-12-07T12:00:00Z");
    const endsAt = new Date("2026-12-07T12:15:00Z");
    await db.appointment.createMany({ data: [
      { tenantId, leadId: subject.id, unitId: branch.id, title: "consulta de teste", startsAt, endsAt, patientName: subject.name },
      { tenantId, leadId: subject.id, unitId: branch.id, title: "consulta de outra pessoa", startsAt, endsAt, patientName: "Outra pessoa" },
      { tenantId, leadId: subject.id, unitId: main.id, title: "consulta na principal", startsAt, endsAt, patientName: subject.name },
    ] });
    const staff = await db.user.create({
      data: { tenantId, name: "Equipe filial", passwordHash: "teste", email: `${randomUUID()}@example.test`, teamRole: "AGENT" },
    });
    await db.userUnit.create({ data: { tenantId, userId: staff.id, unitId: branch.id } });
    const scopedMember: Member = {
      ...clinic.member, teamRole: "AGENT", userId: staff.id, actorUserId: staff.id, extraPermissions: ["pacientes:lgpd"],
    };

    await expect(download(tenantId, clinic.member, outside.id)).resolves.toBeNull();
    await expect(download(tenantId, clinic.member, internalTest.id)).resolves.toBeNull();
    const noChannel = await db.lead.create({ data: { tenantId, phone: "5511920002003" } });
    await expect(download(tenantId, scopedMember, noChannel.id)).resolves.toBeNull();
    const result = await download(tenantId, scopedMember, subject.id);
    expect(result).toMatchObject({ contact: { id: subject.id }, counts: { appointments: 1, appointmentsForReview: 1 }, completed: true });
    expect(result.messages.map((message: { content: string }) => message.content)).toEqual(["texto do titular"]);
  }, 30_000);

  it("conta o impacto no recorte do membro sem atribuir registros por telefone ou adotar canais legados", async () => {
    const [clinic, outsider] = await Promise.all([account(), account()]);
    const { tenantId } = clinic;
    const [main, branch] = await Promise.all([
      db.unit.create({ data: { tenantId, name: "Principal de teste", isPrimary: true } }),
      db.unit.create({ data: { tenantId, name: "Filial de teste" } }),
    ]);
    const [channel, legacy, subject, outside, otherUnit] = await Promise.all([
      db.whatsappInstance.create({ data: { tenantId, unitId: branch.id } }),
      db.whatsappInstance.create({ data: { tenantId, provider: "meta" } }),
      db.lead.create({ data: { tenantId, name: "Pessoa sintética", phone: "5511920002001" } }),
      db.lead.create({ data: { tenantId: outsider.tenantId, name: "Outra conta", phone: "5511920002001" } }),
      db.lead.create({ data: { tenantId, name: "Sem conversa", phone: "5511920002002" } }),
    ]);
    const conversation = await db.conversation.create({ data: { tenantId, leadId: subject.id, whatsappInstanceId: channel.id } });
    const otherConversation = await db.conversation.create({ data: { tenantId: outsider.tenantId, leadId: outside.id } });
    await Promise.all([
      db.leadAdOrigin.createMany({ data: [
        { tenantId, leadId: subject.id, firstAdAt: new Date(), name: "nome do anúncio sintético" },
        { tenantId: outsider.tenantId, leadId: outside.id, firstAdAt: new Date() },
      ] }),
      db.conversationAssignment.createMany({ data: [
        { tenantId, conversationId: conversation.id, actorUserId: clinic.member.userId, via: "panel" },
        { tenantId: outsider.tenantId, conversationId: otherConversation.id, actorUserId: outsider.member.userId, via: "panel" },
      ] }),
      db.handoffNotice.createMany({ data: [
        { tenantId, conversationId: conversation.id, trigger: "agent" },
        { tenantId: outsider.tenantId, conversationId: otherConversation.id, trigger: "agent" },
      ] }),
    ]);
    await db.message.createMany({ data: [
      { conversationId: conversation.id, role: "user", content: "frase do titular", audioUrl: "private:sample" },
      { conversationId: conversation.id, role: "system", content: "frase interna" },
      { conversationId: otherConversation.id, role: "user", content: "frase de outra conta" },
    ] });
    await db.contactLink.create({ data: { tenantId, fromLeadId: subject.id, toLeadId: otherUnit.id, kind: "responsible_for" } });
    await db.satisfactionSurvey.create({
      data: { tenantId, conversationId: conversation.id, provider: "meta", comment: "frase da pesquisa", commentAt: new Date() },
    });

    const startsAt = new Date("2026-12-07T12:00:00Z");
    const endsAt = new Date("2026-12-07T12:15:00Z");
    const calendar = { tenantId, title: "horário sintético", startsAt, endsAt };
    const [within] = await Promise.all([
      db.appointment.create({
        data: { ...calendar, conversationId: conversation.id, unitId: branch.id, icloudEventUrl: "https://example.test/appointment" },
      }),
      db.appointment.create({
        data: { ...calendar, leadId: subject.id, unitId: main.id, googleEventId: "fora-da-unidade" },
      }),
    ]);
    await db.reminderDispatch.createMany({ data: [
      { tenantId, sourceKey: `appointment:${within.id}`, startsAt, minutesBefore: 60, conversationId: conversation.id },
      { tenantId, sourceKey: `appointment:${within.id}`, startsAt, minutesBefore: 30 },
      { tenantId: outsider.tenantId, sourceKey: `appointment:${within.id}`, startsAt, minutesBefore: 15 },
    ] });
    await db.appointmentReschedule.create({
      data: { tenantId, appointmentId: within.id, startsAt, endsAt, nextStartsAt: startsAt, nextEndsAt: endsAt },
    });
    const campaign = await db.broadcastCampaign.create({ data: { tenantId, name: "envio sintético", phoneNumberId: "id", template: {} } });
    await db.broadcastRecipient.createMany({ data: [
      { campaignId: campaign.id, row: 1, phone: subject.phone, parameters: {}, content: "sem vínculo" },
      { campaignId: campaign.id, row: 2, phone: "5511910002008", parameters: {}, content: "com vínculo", appointmentId: within.id },
    ] });
    const staff = await db.user.create({
      data: { tenantId, name: "Equipe filial", passwordHash: "teste", email: `${randomUUID()}@example.test`, teamRole: "AGENT" },
    });
    await db.userUnit.create({ data: { tenantId, userId: staff.id, unitId: branch.id } });
    const member: Member = {
      ...clinic.member, teamRole: "AGENT", userId: staff.id, actorUserId: staff.id, extraPermissions: ["pacientes:lgpd"],
    };

    await expect(impact(tenantId, member, outside.id)).resolves.toBeNull();
    await expect(impact(tenantId, member, otherUnit.id)).resolves.toBeNull();
    await expect(impact(tenantId, { ...member, extraPermissions: [] }, subject.id)).resolves.toBeNull();
    const preview = await impact(tenantId, member, subject.id);
    expect(preview).toMatchObject({
      counts: {
        conversations: 1, messages: 2, voiceReferences: 1, appointments: 1, links: 0,
        appointmentsWithUnconfirmedName: 1, appointmentReschedules: 1,
        adOrigins: 1, conversationAssignments: 1, handoffNotices: 1,
        satisfactionResponses: 1, satisfactionSurveys: 1, broadcastRecipients: 1, reminderDispatches: 2,
      },
      external: { whatsapp: true, icloud: true, googleCalendar: false, clinicorp: false, bitrix: false },
    });
    expect(JSON.stringify(preview)).not.toMatch(/Pessoa sintética|nome do anúncio|frase|private:|example\.test|55119/);
    expect(await db.whatsappInstance.findUnique({ where: { id: legacy.id, tenantId }, select: { unitId: true } }))
      .toEqual({ unitId: null });
  }, 30_000);
});
