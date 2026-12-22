import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BUSINESS_SEGMENTS, JOB_FUNCTIONS, REFERRAL_SOURCES } from "@/lib/br-lead";
import { flowOf } from "@/modules/signup/questions";

/**
 * SEG-02, plano de manutenção 0.4: fluxos da web que leem por e-mail, afiliado
 * ou id sem saber a conta antes. Com `TENANT_SCOPE_GUARD=throw` eles precisam
 * declarar `systemScope`, senão cadastro, comissão e painel admin param.
 */
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
  cookies: vi.fn(async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() })),
}));

const testUrl = (process.env.CRM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL)?.trim();

describe.skipIf(!testUrl)("fluxos entre contas com a trava em throw", () => {
  let db: typeof import("@/lib/prisma").prisma;
  const suffix = randomUUID().slice(0, 8);
  const ids = { clinic: "", signup: "", user: "", affiliate: "", agent: "", appointment: "" };
  const code = `TESTE${suffix.toUpperCase()}`;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    const name = decodeURIComponent(target.pathname.slice(1));
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(name)) {
      throw new Error("Use um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    db = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    const clinic = await db.tenant.create({ data: { name: `Clínica ${suffix}` } });
    const signup = await db.tenant.create({ data: { name: `Indicada ${suffix}` } });
    const user = await db.user.create({ data: { tenantId: clinic.id, email: `escopo-${suffix}@fechai.test`, role: "OWNER" } });
    const affiliate = await db.affiliate.create({ data: { userId: user.id, code, status: "ACTIVE" } });
    const agent = await db.agent.create({ data: { tenantId: clinic.id, name: "Agente", isPrimary: true } });
    const startsAt = new Date(Date.now() + 86_400_000);
    const appointment = await db.appointment.create({
      data: { tenantId: clinic.id, title: "Avaliação", startsAt, endsAt: new Date(+startsAt + 1_800_000), clinicorpAppointmentId: "77" },
    });
    Object.assign(ids, { clinic: clinic.id, signup: signup.id, user: user.id, affiliate: affiliate.id, agent: agent.id, appointment: appointment.id });
  }, 30_000);

  afterAll(async () => {
    try {
      if (db) await db.tenant.deleteMany({ where: { id: { in: [ids.clinic, ids.signup] } } });
    } finally {
      await (await import("@/lib/prisma")).prisma.$disconnect();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it("afiliado: clique, cadastro, comissão e painel", async () => {
    const service = await import("@/modules/affiliates/service");
    const stats = await import("@/modules/affiliates/stats");
    const click = await service.trackClick({ code });
    expect(click?.status).toBe("CLICK");

    const referral = await service.attachReferralToTenant({ code, tenantId: ids.signup });
    expect(referral).toMatchObject({ id: click?.id, status: "SIGNED_UP", tenantId: ids.signup });

    const commission = await service.recordCommissionForPayment({
      tenantId: ids.signup, planKey: "PRO", amountPaidCents: 10_000, stripeEventId: `evt_${suffix}`,
    });
    expect(commission?.baseAmountCents).toBe(10_000);
    expect(await service.countActiveSales(ids.affiliate)).toBe(1);
    expect((await stats.getAffiliateOverview(ids.affiliate)).funnel).toMatchObject({ active: 1, clicks: 1 });
    expect(await stats.listReferrals(ids.affiliate)).toHaveLength(1);
  });

  it("afiliado: cadastro sem clique cria a indicação", async () => {
    const service = await import("@/modules/affiliates/service");
    await db.referral.deleteMany({ where: { affiliateId: ids.affiliate } });
    expect(await service.attachReferralToTenant({ code, tenantId: ids.signup })).toMatchObject({ status: "SIGNED_UP" });
  });

  it("admin: e-mail repetido, senha nova, tokens, propostas e cópia de agente", async () => {
    const admin = await import("@/modules/admin/service");
    const email = `escopo-${suffix}@fechai.test`;
    expect(await admin.adminCreateAccount({ tenantName: "X", email, role: "OWNER", planKey: "FREE" }))
      .toEqual({ ok: false, error: "Já existe um usuário com esse e-mail." });
    expect(await admin.adminSetUserPassword(ids.user, "Mv7!kQz9#Lr")).toMatchObject({ ok: true, tenantId: ids.clinic });

    const { listAllMcpTokens } = await import("@/modules/agent-mcp/tokens");
    expect(Array.isArray(await listAllMcpTokens())).toBe(true);

    const proposal = await db.agentChangeProposal.create({
      data: { tenantId: ids.clinic, agentId: ids.agent, tokenId: "t", before: {}, after: {}, baseHash: "h", expiresAt: new Date(Date.now() + 86_400_000) },
    });
    const { rejectProposal } = await import("@/modules/agent-mcp/proposal-decision");
    expect(await rejectProposal(proposal.id, "não serve", { id: ids.user, email })).toMatchObject({ ok: true });

    const { buildAgentPackage } = await import("@/modules/agent-engine/transfer");
    expect(await buildAgentPackage(ids.agent)).not.toBeNull();
    expect(await buildAgentPackage(ids.agent, ids.signup)).toBeNull();
  });

  it("cadastro público: e-mail já usado em outra conta é recusado", async () => {
    vi.doMock("@/lib/rate-limit", async (original) => ({
      ...(await original<typeof import("@/lib/rate-limit")>()),
      rateLimit: vi.fn(async () => ({ allowed: true, remaining: 9, resetSeconds: 0 })),
    }));
    const { POST } = await import("@/app/api/register/route");
    const businessSegment = BUSINESS_SEGMENTS[0].value;
    const flow = flowOf(businessSegment)!;
    const answers = Object.fromEntries([...flow.company, ...flow.routine]
      .map(({ key, max, options }) => [key, max === 1 ? options[0].value : [options[0].value]]));
    const response = await POST(new Request("http://localhost/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `escopo-${suffix}@fechai.test`, password: "Mv7!kQz9#Lr", name: "Ana Souza", jobFunction: JOB_FUNCTIONS[0].value,
        phone: "11987654321", businessName: "Clínica Aurora", city: "Campinas", state: "SP", businessSegment, answers, referralSource: REFERRAL_SOURCES[0].value, roles: ["cliente"],
      }),
    }));
    expect(await response.json()).toEqual({ error: "Você já tem conta com este e-mail.", block: "has_account" });
    expect(response.status).toBe(409);
  });

  it("Clinicorp: o envio logo após marcar encontra o próprio registro", async () => {
    const { processClinicorpSync } = await import("@/modules/scheduling/clinicorp-sync");
    const row = await db.appointment.findUniqueOrThrow({ where: { id: ids.appointment } });
    const job = await db.clinicorpAppointmentSync.create({
      data: {
        tenantId: ids.clinic, appointmentId: ids.appointment, nextAttemptAt: new Date(0),
        payload: { title: "Avaliação", startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), timeZone: "America/Sao_Paulo" },
        target: { subscriberId: "s", businessId: "1", dentistId: null, categoryDescription: null },
      },
    });
    expect(await processClinicorpSync(job)).toEqual({ status: "synced", appointmentId: "77" });
    expect(await processClinicorpSync(job)).toEqual({ status: "synced", appointmentId: "77" });
  });
});
