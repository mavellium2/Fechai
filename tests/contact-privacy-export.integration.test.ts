import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("exportação individual no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let db: typeof import("@/lib/prisma").prisma;
  let prepare: typeof import("@/modules/contacts/privacy-export").prepareContactPrivacyExport;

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
});
