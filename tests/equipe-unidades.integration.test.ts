import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * SEG-06/07/11/22 no PostgreSQL de verdade: convite de uso único, travas da
 * equipe, "liberar para a fila", unidades e limites do plano. A extensão de
 * escopo roda em modo `throw`: consulta sem `tenantId` derruba o teste.
 *
 * Só roda com `CRM_TEST_DATABASE_URL` (ou `TEST_DATABASE_URL`) num PostgreSQL
 * local cujo nome tenha "test", como os outros testes de integração.
 */

const actor = vi.hoisted(() => ({ tenantId: "", userId: "", email: "", teamRole: "OWNER" }));

const session = () => ({ user: { id: actor.userId, email: actor.email, role: "OWNER", tenantId: actor.tenantId, teamRole: actor.teamRole } });
vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({
  requireSession: vi.fn(async () => session()),
  requireTenant: vi.fn(async () => ({ session: session(), tenantId: actor.tenantId, member: {
    userId: actor.userId, tenantId: actor.tenantId, teamRole: actor.teamRole, actorUserId: actor.userId, impersonating: false,
  } })),
  requireOwner: vi.fn(async () => session()),
  requireSuperadmin: vi.fn(async () => { throw new Error("NEXT_REDIRECT"); }),
  requireGuest: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => session()) }));
vi.mock("@/lib/impersonation", () => ({ getImpersonation: vi.fn(async () => null), setImpersonation: vi.fn(), clearImpersonation: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() })),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
  redirect: vi.fn(() => { throw new Error("NEXT_REDIRECT"); }),
}));

const testUrl = (process.env.CRM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL)?.trim();
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

describe.skipIf(!testUrl)("equipe, convites e unidades no PostgreSQL (SEG-06/07/11/22)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  const tenants: string[] = [];
  let tenantId = "";
  let ownerId = "";
  let otherTenantId = "";

  beforeAll(async () => {
    if (!testUrl) throw new Error("Defina CRM_TEST_DATABASE_URL.");
    const target = new URL(testUrl);
    const databaseName = decodeURIComponent(target.pathname.slice(1));
    if (!["postgres:", "postgresql:"].includes(target.protocol) || !loopback.has(target.hostname)
      || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(databaseName)) {
      throw new Error("A base deste teste deve ser um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    const suffix = randomUUID().slice(0, 8);
    const tenant = await prisma.tenant.create({ data: { name: `Equipe ${suffix}`, planKey: "FREE", onboardingCompleted: true } });
    const other = await prisma.tenant.create({ data: { name: `Outra ${suffix}`, onboardingCompleted: true } });
    tenants.push(tenant.id, other.id);
    tenantId = tenant.id;
    otherTenantId = other.id;
    const owner = await prisma.user.create({ data: { tenantId, email: `dono-${suffix}@fechai.test`, name: "Dona", role: "OWNER", teamRole: "OWNER" } });
    ownerId = owner.id;
    Object.assign(actor, { tenantId, userId: ownerId, email: owner.email, teamRole: "OWNER" });
  }, 30_000);

  afterAll(async () => {
    try {
      if (prisma && tenants.length) await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    } finally {
      await (await import("@/lib/prisma")).prisma.$disconnect();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  const email = () => `pessoa-${randomUUID().slice(0, 8)}@fechai.test`;

  async function member(teamRole: "OWNER" | "ADMIN" | "AGENT" | "VIEWER") {
    return prisma.user.create({ data: { tenantId, email: email(), name: teamRole, role: "OWNER", teamRole } });
  }

  it("convite: uso único, com o papel e as unidades do convite", async () => {
    const { createInvitation, acceptInvitation, resolveInvitation } = await import("@/modules/team/invitations");
    const { ensurePrimaryUnit } = await import("@/modules/units/units");
    const primary = await ensurePrimaryUnit(tenantId);
    const foreign = await prisma.unit.create({ data: { tenantId: otherTenantId, name: "De outra conta" } });
    const address = email();

    const created = await createInvitation({ tenantId, email: address.toUpperCase(), teamRole: "AGENT", invitedBy: { id: ownerId, label: "Dona" }, unitIds: [primary.id, foreign.id] });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    // Segundo convite em aberto para o mesmo e-mail é recusado.
    expect(await createInvitation({ tenantId, email: address, teamRole: "AGENT", invitedBy: { id: ownerId, label: "Dona" } }))
      .toEqual({ ok: false, problem: "already_invited" });

    const resolved = await resolveInvitation(created.token);
    expect(resolved).toMatchObject({ tenantId, email: address, teamRole: "AGENT", unitIds: [primary.id] });

    const accepted = await acceptInvitation({ token: created.token, name: "Atendente", passwordHash: "hash" });
    expect(accepted).toMatchObject({ ok: true, tenantId, teamRole: "AGENT" });
    if (!accepted.ok) return;
    const units = await prisma.userUnit.findMany({ where: { tenantId, userId: accepted.userId }, select: { unitId: true } });
    expect(units).toEqual([{ unitId: primary.id }]);

    // Uso único: o mesmo link não cria outro login.
    expect(await acceptInvitation({ token: created.token, name: "De novo", passwordHash: "hash" })).toEqual({ ok: false, problem: "invalid" });
    expect(await resolveInvitation(created.token)).toBeNull();
    // E-mail que já tem login não é convidado (1 login = 1 clínica).
    expect(await createInvitation({ tenantId: otherTenantId, email: address, teamRole: "AGENT", invitedBy: { id: ownerId, label: "Dona" } }))
      .toEqual({ ok: false, problem: "email_taken" });
  });

  it("convite vencido ou cancelado não vale", async () => {
    const { createInvitation, resolveInvitation, revokeInvitation } = await import("@/modules/team/invitations");
    const old = await createInvitation({ tenantId, email: email(), teamRole: "VIEWER", invitedBy: { id: ownerId, label: "Dona" }, now: new Date(Date.now() - 73 * 3_600_000) });
    expect(old.ok && await resolveInvitation(old.token)).toBeNull();
    const revoked = await createInvitation({ tenantId, email: email(), teamRole: "VIEWER", invitedBy: { id: ownerId, label: "Dona" } });
    if (!revoked.ok) throw new Error("convite não criado");
    expect(await revokeInvitation(otherTenantId, revoked.id)).toBe(false);
    expect(await revokeInvitation(tenantId, revoked.id)).toBe(true);
    expect(await resolveInvitation(revoked.token)).toBeNull();
  });

  it("travas da equipe: a si mesmo, Admin x Dono e último Dono", async () => {
    const { changeMemberRole, deactivateMember } = await import("@/modules/team/manage");
    const owner = { userId: ownerId, teamRole: "OWNER" };
    const admin = await member("ADMIN");
    const agent = await member("AGENT");

    expect(await changeMemberRole({ tenantId, actor: owner, userId: ownerId, teamRole: "ADMIN" })).toEqual({ ok: false, problem: "self" });
    expect(await changeMemberRole({ tenantId, actor: { userId: admin.id, teamRole: "ADMIN" }, userId: ownerId, teamRole: "AGENT" }))
      .toEqual({ ok: false, problem: "admin_vs_owner" });
    expect(await changeMemberRole({ tenantId, actor: { userId: admin.id, teamRole: "ADMIN" }, userId: agent.id, teamRole: "OWNER" }))
      .toEqual({ ok: false, problem: "admin_vs_owner" });
    // Outro Dono não tira o papel do único Dono ativo além dele mesmo.
    const second = await member("OWNER");
    expect(await deactivateMember({ tenantId, actor: { userId: second.id, teamRole: "OWNER" }, userId: ownerId, reason: "teste" }))
      .toMatchObject({ ok: true });
    expect(await changeMemberRole({ tenantId, actor: { userId: admin.id, teamRole: "ADMIN" }, userId: second.id, teamRole: "ADMIN" }))
      .toEqual({ ok: false, problem: "admin_vs_owner" });
    await prisma.user.updateMany({ where: { id: ownerId, tenantId }, data: { active: true, deactivatedAt: null, deactivationReason: null } });
    await prisma.user.updateMany({ where: { id: second.id, tenantId }, data: { active: false } });
    expect(await changeMemberRole({ tenantId, actor: { userId: second.id, teamRole: "OWNER" }, userId: ownerId, teamRole: "ADMIN" }))
      .toEqual({ ok: false, problem: "last_owner" });
    // Pessoa de outra conta não é encontrada.
    const stranger = await prisma.user.create({ data: { tenantId: otherTenantId, email: email(), role: "OWNER", teamRole: "AGENT" } });
    expect(await changeMemberRole({ tenantId, actor: owner, userId: stranger.id, teamRole: "VIEWER" })).toEqual({ ok: false, problem: "not_found" });
  });

  it("desativar derruba as sessões e passa o CRM para quem assume; excluir só sem vínculo", async () => {
    const { deactivateMember } = await import("@/modules/team/manage");
    const agent = await member("AGENT");
    const lead = await prisma.lead.create({ data: { tenantId, phone: `55119${String(Date.now()).slice(-8)}`, name: "Contato" } });
    const conversation = await prisma.conversation.create({
      data: { tenantId, leadId: lead.id, assignedUserId: agent.id, assignedAt: new Date(), agentPaused: true },
    });
    const before = await prisma.user.findFirst({ where: { id: agent.id, tenantId }, select: { sessionVersion: true } });

    const successor = await member("AGENT");
    await prisma.leadTask.create({ data: { tenantId, leadId: lead.id, text: "Ligar", dueAt: new Date(), assignedUserId: agent.id } });
    const input = { tenantId, actor: { userId: ownerId, teamRole: "OWNER" }, userId: agent.id, reason: "saiu da clínica" };
    expect(await deactivateMember(input)).toEqual({ ok: false, problem: "needs_successor" });
    expect(await deactivateMember({ ...input, successorId: agent.id })).toEqual({ ok: false, problem: "bad_successor" });
    const result = await deactivateMember({ ...input, successorId: successor.id });
    expect(result).toEqual({ ok: true, label: agent.email, transferred: 1, tasks: 1, released: 0, successor: successor.email });

    const after = await prisma.user.findFirst({ where: { id: agent.id, tenantId }, select: { active: true, sessionVersion: true, deactivationReason: true } });
    expect(after).toMatchObject({ active: false, deactivationReason: "saiu da clínica" });
    expect(after!.sessionVersion).toBe(before!.sessionVersion + 1);
    expect(await prisma.conversation.findFirst({ where: { id: conversation.id, tenantId }, select: { assignedUserId: true, needsHuman: true } }))
      .toEqual({ assignedUserId: successor.id, needsHuman: false });
    expect(await prisma.leadTask.count({ where: { tenantId, assignedUserId: successor.id } })).toBe(1);
    expect(await prisma.conversationAssignment.count({ where: { tenantId, conversationId: conversation.id, fromUserId: agent.id, toUserId: successor.id, via: "deactivation" } })).toBe(1);
    const { deleteMember } = await import("@/modules/team/manage");
    const owner = { userId: ownerId, teamRole: "OWNER" };
    expect(await deleteMember({ tenantId, actor: owner, userId: successor.id })).toEqual({ ok: false, problem: "linked" });
    const clean = await member("AGENT");
    expect(await deleteMember({ tenantId: otherTenantId, actor: owner, userId: clean.id })).toEqual({ ok: false, problem: "not_found" });
    expect(await deleteMember({ tenantId, actor: owner, userId: clean.id })).toEqual({ ok: true, label: clean.email });
    // Inativo não recebe atendimento.
    const { assumeConversation } = await import("@/modules/crm/assignments");
    expect(await assumeConversation({ tenantId, conversationId: conversation.id, userId: agent.id })).toBe("unavailable");
  });

  it("liberar para a fila: só com o responsável esperado; Visualizador não recebe atendimento", async () => {
    const { releaseConversation, assumeConversation } = await import("@/modules/crm/assignments");
    const agent = await member("AGENT");
    const viewer = await member("VIEWER");
    const lead = await prisma.lead.create({ data: { tenantId, phone: `55118${String(Date.now()).slice(-8)}` } });
    const conversation = await prisma.conversation.create({ data: { tenantId, leadId: lead.id, needsHuman: true } });

    expect(await assumeConversation({ tenantId, conversationId: conversation.id, userId: viewer.id })).toBe("unavailable");
    expect(await releaseConversation({ tenantId, conversationId: conversation.id, actor: { kind: "user", userId: agent.id }, via: "panel" })).toBe("not_assigned");
    expect(await assumeConversation({ tenantId, conversationId: conversation.id, userId: agent.id })).toBe("claimed");
    expect(await releaseConversation({ tenantId, conversationId: conversation.id, actor: { kind: "user", userId: ownerId }, expectedUserId: ownerId, via: "panel" })).toBe("assigned_elsewhere");
    expect(await releaseConversation({ tenantId: otherTenantId, conversationId: conversation.id, actor: { kind: "user", userId: ownerId }, via: "panel" })).toBe("unavailable");
    expect(await releaseConversation({ tenantId, conversationId: conversation.id, actor: { kind: "user", userId: agent.id }, expectedUserId: agent.id, via: "panel" })).toBe("released");
    expect(await prisma.conversation.findFirst({ where: { id: conversation.id, tenantId }, select: { assignedUserId: true, needsHuman: true, agentPaused: true } }))
      .toEqual({ assignedUserId: null, needsHuman: true, agentPaused: true });
    expect(await prisma.auditLog.count({ where: { tenantId, event: "handoff.released" } })).toBeGreaterThan(0);
  });

  it("unidades: a principal nasce uma vez e adota os números de antes; id de outra conta nunca vale", async () => {
    const { ensurePrimaryUnit, resolveUnitId } = await import("@/modules/units/units");
    const fresh = await prisma.tenant.create({ data: { name: `Unidades ${randomUUID().slice(0, 8)}`, onboardingCompleted: true } });
    tenants.push(fresh.id);
    const legacy = await prisma.whatsappInstance.create({ data: { tenantId: fresh.id, provider: "evolution", status: "connected", externalId: `qa-${randomUUID()}` } });

    const [a, b] = await Promise.all([ensurePrimaryUnit(fresh.id), ensurePrimaryUnit(fresh.id)]);
    expect(a.id).toBe(b.id);
    expect(await prisma.unit.count({ where: { tenantId: fresh.id, isPrimary: true } })).toBe(1);
    expect(await prisma.whatsappInstance.findFirst({ where: { id: legacy.id, tenantId: fresh.id }, select: { unitId: true } })).toEqual({ unitId: a.id });

    const foreign = await prisma.unit.create({ data: { tenantId: otherTenantId, name: "Filial de outra conta" } });
    expect(await resolveUnitId(fresh.id, foreign.id)).toBe(a.id);
  });

  it("Atendente com unidade só vê e só age nas conversas dos números dela", async () => {
    const { ensurePrimaryUnit, conversationUnitWhere, setMemberUnits } = await import("@/modules/units/units");
    const primary = await ensurePrimaryUnit(tenantId);
    const branch = await prisma.unit.create({ data: { tenantId, name: "Filial" } });
    const branchNumber = await prisma.whatsappInstance.create({ data: { tenantId, unitId: branch.id, provider: "evolution", status: "connected", externalId: `qa-${randomUUID()}` } });
    const agent = await member("AGENT");
    await setMemberUnits(tenantId, agent.id, [primary.id, "inexistente"]);
    expect(await prisma.userUnit.count({ where: { tenantId, userId: agent.id } })).toBe(1);

    const lead = await prisma.lead.create({ data: { tenantId, phone: `55117${String(Date.now()).slice(-8)}` } });
    const inBranch = await prisma.conversation.create({ data: { tenantId, leadId: lead.id, whatsappInstanceId: branchNumber.id } });
    const lead2 = await prisma.lead.create({ data: { tenantId, phone: `55116${String(Date.now()).slice(-8)}` } });
    const legacyConversation = await prisma.conversation.create({ data: { tenantId, leadId: lead2.id } });

    const scope = await conversationUnitWhere(tenantId, { userId: agent.id, teamRole: "AGENT" });
    const visible = await prisma.conversation.findMany({ where: { tenantId, id: { in: [inBranch.id, legacyConversation.id] }, AND: [scope] }, select: { id: true } });
    expect(visible.map((c) => c.id)).toEqual([legacyConversation.id]);
    // Dono e Admin veem todas.
    expect(await conversationUnitWhere(tenantId, { userId: ownerId, teamRole: "OWNER" })).toEqual({});

    Object.assign(actor, { userId: agent.id, email: agent.email, teamRole: "AGENT" });
    try {
      const conversas = await import("@/app/(dashboard)/conversas/actions");
      expect(await conversas.resolveConversation(inBranch.id)).toEqual({ ok: false, error: "Conversa não encontrada." });
      expect(await prisma.conversation.findFirst({ where: { id: inBranch.id, tenantId }, select: { needsHuman: true } })).toEqual({ needsHuman: false });
    } finally {
      Object.assign(actor, { userId: ownerId, email: "", teamRole: "OWNER" });
    }
  });

  it("limites do plano: convite em aberto conta e o override do admin vence", async () => {
    const { teamLimitProblem, teamLimits } = await import("@/modules/billing/team-limits");
    const fresh = await prisma.tenant.create({ data: { name: `Limites ${randomUUID().slice(0, 8)}`, planKey: "FREE", onboardingCompleted: true } });
    tenants.push(fresh.id);
    const { maxUsers } = (await import("@/modules/billing/plans")).planOf("FREE");
    for (let i = 0; i < maxUsers - 1; i++) {
      await prisma.user.create({ data: { tenantId: fresh.id, email: email(), role: "OWNER", teamRole: "AGENT" } });
    }
    expect(await teamLimitProblem(fresh.id, "users")).toBeNull();
    await prisma.invitation.create({ data: { tenantId: fresh.id, email: email(), teamRole: "AGENT", tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
    expect((await teamLimits(fresh.id)).users).toEqual({ used: maxUsers, limit: maxUsers });
    expect(await teamLimitProblem(fresh.id, "users")).toMatch(/plano da conta permite/);

    await prisma.tenant.update({ where: { id: fresh.id }, data: { userLimitOverride: maxUsers + 5 } });
    expect(await teamLimitProblem(fresh.id, "users")).toBeNull();
    // A principal conta como uma unidade mesmo antes de existir.
    expect((await teamLimits(fresh.id)).units.used).toBe(1);
  });
});
