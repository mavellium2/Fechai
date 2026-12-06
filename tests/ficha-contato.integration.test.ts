import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: async () => null }));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("ficha do contato no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let prisma: typeof import("@/lib/prisma").prisma;
  let relationship: typeof import("@/modules/contacts/relationship");
  let loadContactProfile: typeof import("@/modules/contacts/profile").loadContactProfile;
  let optedOutLead: typeof import("@/modules/contacts/opt-out").optedOutLead;
  let migration: typeof import("@/modules/opportunities/migration");
  let setCrmEnabled: typeof import("@/modules/crm/activation").setCrmEnabled;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    relationship = await import("@/modules/contacts/relationship");
    ({ loadContactProfile } = await import("@/modules/contacts/profile"));
    ({ optedOutLead } = await import("@/modules/contacts/opt-out"));
    migration = await import("@/modules/opportunities/migration");
    ({ setCrmEnabled } = await import("@/modules/crm/activation"));
  }, 30_000);

  afterAll(async () => {
    try {
      await prisma?.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function account() {
    const { id: tenantId } = await prisma.tenant.create({ data: { name: `Ficha ${randomUUID()}`, status: "active" } });
    tenantIds.push(tenantId);
    const user = await prisma.user.create({ data: { tenantId, email: `${randomUUID()}@teste.local`, name: "Ana", passwordHash: "x" } });
    let phone = 0;
    const lead = (name: string, data: Record<string, unknown> = {}) =>
      prisma.lead.create({ data: { tenantId, name, phone: `55119700${String(++phone).padStart(5, "0")}`, ...data } });
    return { tenantId, userId: user.id, lead };
  }

  it("guarda responsável, origem informada e opt-out sem trocar origem comprovada", async () => {
    const a = await account();
    const b = await account();
    const manual = await a.lead("Maria", { originChannel: "manual" });
    const proven = await a.lead("João", { originChannel: "whatsapp_qr" });
    const base = { tenantId: a.tenantId, scope: undefined, actorUserId: a.userId, ownerUserId: a.userId, optedOut: true };

    expect(await relationship.saveRelationship({ ...base, leadId: manual.id, ownerUserId: b.userId })).toBe("invalid");
    expect(await relationship.saveRelationship({ ...base, leadId: manual.id, tenantId: b.tenantId })).toBe("not_found");
    expect(await relationship.saveRelationship({ ...base, leadId: proven.id, origin: "referral" })).toBe("invalid");
    expect(await relationship.saveRelationship({ ...base, leadId: manual.id, origin: "instagram" })).toBe("saved");
    expect(await relationship.saveRelationship({ ...base, leadId: manual.id, origin: "instagram" })).toBe("unchanged");
    const saved = await prisma.lead.findFirstOrThrow({ where: { id: manual.id, tenantId: a.tenantId } });
    expect(saved).toMatchObject({ ownerUserId: a.userId, originChannel: "instagram", optOutById: a.userId });
    expect(saved.optOutAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { tenantId: a.tenantId, targetId: manual.id, event: "crm.opt_out_changed" } })).toBe(1);
    expect((await prisma.lead.findMany({ where: { tenantId: a.tenantId, ...optedOutLead }, select: { id: true } })).map(({ id }) => id)).toEqual([manual.id]);

    await relationship.saveRelationship({ ...base, leadId: manual.id, optedOut: false });
    expect(await prisma.lead.count({ where: { tenantId: a.tenantId, ...optedOutLead } })).toBe(0);
    const conversation = await prisma.conversation.create({ data: { tenantId: a.tenantId, leadId: proven.id, followUpReason: "stop" } });
    expect(conversation.id).toBeTruthy();
    expect(await prisma.lead.count({ where: { tenantId: a.tenantId, ...optedOutLead } })).toBe(1);
  }, 30_000);

  it("liga pessoas da mesma conta, sem repetir nem inverter", async () => {
    const a = await account();
    const b = await account();
    const mother = await a.lead("Mãe");
    const child = await a.lead("Filho");
    const friend = await a.lead("Amiga");
    const outsider = await b.lead("De fora");
    const link = (leadId: string, otherId: string, choice: string) => relationship.linkContacts({ tenantId: a.tenantId, leadId, otherId, choice, scope: undefined });

    expect(await link(mother.id, mother.id, "relative")).toBe("invalid");
    expect(await link(mother.id, outsider.id, "relative")).toBe("not_found");
    expect(await link(mother.id, child.id, "dependent")).toBe("linked");
    expect(await link(child.id, mother.id, "guardian")).toBe("exists");
    expect(await link(child.id, friend.id, "referrer")).toBe("linked");
    expect(await link(child.id, mother.id, "referrer")).toBe("has_referrer");

    const profile = await loadContactProfile({ tenantId: a.tenantId, leadId: child.id, scope: undefined, showCrm: false });
    expect(profile!.links.map(({ kind, outgoing, other }) => [kind, outgoing, other.name])).toEqual([
      ["responsible_for", false, "Mãe"], ["referred", false, "Amiga"],
    ]);
    expect(await relationship.unlinkContacts({ tenantId: a.tenantId, leadId: friend.id, linkId: profile!.links[0].id, scope: undefined })).toBe(false);
    expect(await relationship.unlinkContacts({ tenantId: a.tenantId, leadId: child.id, linkId: profile!.links[0].id, scope: undefined })).toBe(true);
    expect((await relationship.searchContactsToLink({ tenantId: a.tenantId, leadId: child.id, term: "m", scope: undefined }))).toEqual([]);
    expect((await relationship.searchContactsToLink({ tenantId: a.tenantId, leadId: child.id, term: "de fora", scope: undefined }))).toEqual([]);
  }, 30_000);

  it("monta a ficha com situação e oportunidades quando o CRM com funis está ligado", async () => {
    const a = await account();
    await setCrmEnabled(a.tenantId, true);
    const stages = await prisma.pipelineStage.findMany({ where: { tenantId: a.tenantId, pipeline: { key: "default" } } });
    const person = await a.lead("Vinícius", { stageId: stages.find((stage) => stage.kind === "won")!.id });
    await migration.applyFunnelMigration(a.tenantId);
    const before = await loadContactProfile({ tenantId: a.tenantId, leadId: person.id, scope: undefined, showCrm: true });
    expect(before).toMatchObject({ funnels: false, situation: null, opportunities: [] });
    await migration.setFunnelBoard(a.tenantId, true);
    const after = await loadContactProfile({ tenantId: a.tenantId, leadId: person.id, scope: undefined, showCrm: true });
    expect(after).toMatchObject({ funnels: true, situation: "patient_active" });
    expect(after!.opportunities.map(({ stage }) => stage.name)).toEqual(["Vai iniciar tratamento"]);
  }, 30_000);
});
