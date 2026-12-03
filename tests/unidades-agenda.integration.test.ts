import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * SEG-07 e SEG-11 no PostgreSQL de verdade, a parte que fechou os cards:
 * - dois números QR em duas unidades: cada contato entra pela unidade do número
 *   em que escreveu e a resposta sai por esse mesmo número;
 * - a agenda de uma unidade não bloqueia o horário de outra;
 * - o recorte por unidade das telas (Conversas, Agenda, Relatórios);
 * - "liberar para a fila" abre uma espera nova (o prazo volta a contar).
 *
 * Mesma trava dos outros testes de integração: só roda com
 * `CRM_TEST_DATABASE_URL` (ou `TEST_DATABASE_URL`) num PostgreSQL local de teste.
 */

const actor = vi.hoisted(() => ({ tenantId: "", userId: "", email: "", teamRole: "OWNER" }));
const sends = vi.hoisted(() => [] as { externalId: string; phone: string; text: string }[]);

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
// O "WhatsApp" do teste: guarda por qual número (externalId) cada envio saiu.
vi.mock("@/modules/whatsapp/meta-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/whatsapp/meta-config")>();
  const fake = {
    name: "evolution",
    isConfigured: () => true,
    sendMessage: async (externalId: string, phone: string, text: string) => {
      sends.push({ externalId, phone, text });
      return `msg-${randomUUID()}`;
    },
    sendGroupMessage: async () => `grp-${randomUUID()}`,
  };
  return { ...actual, getWhatsAppProviderForInstance: (() => fake) as unknown as typeof actual.getWhatsAppProviderForInstance };
});

const testUrl = (process.env.CRM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL)?.trim();
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

describe.skipIf(!testUrl)("unidades: números, agenda, recortes e fila (SEG-07/11)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  const tenants: string[] = [];
  let tenantId = "";
  let ownerId = "";
  let primaryId = "";
  let branchId = "";
  let branchAgentId = "";
  const qrPrimary = `qa-principal-${randomUUID().slice(0, 8)}`;
  const qrBranch = `qa-filial-${randomUUID().slice(0, 8)}`;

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
    const tenant = await prisma.tenant.create({ data: { name: `Unidades ${suffix}`, onboardingCompleted: true } });
    tenants.push(tenant.id);
    tenantId = tenant.id;
    const owner = await prisma.user.create({ data: { tenantId, email: `dono-unidades-${suffix}@fechai.test`, name: "Dona", role: "OWNER", teamRole: "OWNER" } });
    ownerId = owner.id;
    await prisma.agent.create({ data: { tenantId, name: "Agente principal", isPrimary: true } });
    const branchAgent = await prisma.agent.create({ data: { tenantId, name: "Agente da Filial" } });
    branchAgentId = branchAgent.id;

    const { ensurePrimaryUnit } = await import("@/modules/units/units");
    primaryId = (await ensurePrimaryUnit(tenantId)).id;
    branchId = (await prisma.unit.create({ data: { tenantId, name: "Filial", agentId: branchAgentId } })).id;
    // `agentReplies: false`: o webhook registra a mensagem e não chama a IA.
    await prisma.whatsappInstance.create({ data: { tenantId, unitId: primaryId, provider: "evolution", status: "connected", externalId: qrPrimary, agentReplies: false } });
    await prisma.whatsappInstance.create({ data: { tenantId, unitId: branchId, provider: "evolution", status: "connected", externalId: qrBranch, agentReplies: false } });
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

  const phone = () => `55119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

  async function receive(externalId: string, fromPhone: string, text: string) {
    const { processIncomingWhatsapp } = await import("@/modules/whatsapp/process-incoming");
    const provider = { name: "evolution", isConfigured: () => true } as unknown as Parameters<typeof processIncomingWhatsapp>[1];
    return processIncomingWhatsapp({ instanceExternalId: externalId, fromPhone, text, isGroup: false } as Parameters<typeof processIncomingWhatsapp>[0], provider);
  }

  async function conversationOf(contactPhone: string) {
    return prisma.conversation.findFirst({
      where: { tenantId, lead: { phone: contactPhone } },
      select: { id: true, whatsappInstanceId: true, agentId: true, whatsappInstance: { select: { externalId: true, unitId: true } } },
    });
  }

  it("dois números QR: cada contato entra pela unidade do número e a resposta sai por ele", async () => {
    const atBranch = phone();
    const atPrimary = phone();
    await receive(qrBranch, atBranch, "Oi, quero marcar na filial");
    await receive(qrPrimary, atPrimary, "Oi, quero marcar na principal");

    const branchConversation = await conversationOf(atBranch);
    const primaryConversation = await conversationOf(atPrimary);
    expect(branchConversation?.whatsappInstance).toEqual({ externalId: qrBranch, unitId: branchId });
    expect(primaryConversation?.whatsappInstance).toEqual({ externalId: qrPrimary, unitId: primaryId });
    // A conversa nova da Filial é do agente da Filial.
    expect(branchConversation?.agentId).toBe(branchAgentId);

    const { sendManualReply } = await import("@/modules/agent-engine/conversation");
    sends.length = 0;
    expect(await sendManualReply(tenantId, branchConversation!.id, "Resposta da filial", { actorUserId: ownerId })).toMatchObject({ ok: true });
    expect(await sendManualReply(tenantId, primaryConversation!.id, "Resposta da principal", { actorUserId: ownerId })).toMatchObject({ ok: true });
    expect(sends.find((s) => s.text === "Resposta da filial")?.externalId).toBe(qrBranch);
    expect(sends.find((s) => s.text === "Resposta da principal")?.externalId).toBe(qrPrimary);
  });

  it("o número da Filial fora do ar: a resposta espera, nunca sai pelo da principal", async () => {
    const atBranch = phone();
    await receive(qrBranch, atBranch, "Olá");
    const conversation = await conversationOf(atBranch);
    await prisma.whatsappInstance.updateMany({ where: { tenantId, externalId: qrBranch }, data: { status: "disconnected" } });
    try {
      const { sendManualReply } = await import("@/modules/agent-engine/conversation");
      sends.length = 0;
      const result = await sendManualReply(tenantId, conversation!.id, "Não pode sair pela principal", { actorUserId: ownerId });
      expect(result.ok).toBe(false);
      expect(sends.some((s) => s.externalId === qrPrimary)).toBe(false);
    } finally {
      await prisma.whatsappInstance.updateMany({ where: { tenantId, externalId: qrBranch }, data: { status: "connected" } });
    }
  });

  it("a caixa de entrada usa a principal para a conversa sem número vinculado", async () => {
    const { setMemberUnits } = await import("@/modules/units/units");
    const { sendManualMessage } = await import("@/app/(dashboard)/conversas/actions");
    const attendant = await prisma.user.create({ data: {
      tenantId, email: `atendente-principal-${randomUUID()}@fechai.test`, role: "OWNER", teamRole: "AGENT",
    } });
    await setMemberUnits(tenantId, attendant.id, [primaryId]);
    const contactPhone = phone();
    const lead = await prisma.lead.create({ data: { tenantId, phone: contactPhone } });
    const conversation = await prisma.conversation.create({ data: { tenantId, leadId: lead.id } });
    const previousActor = { ...actor };
    Object.assign(actor, { userId: attendant.id, email: attendant.email, teamRole: "AGENT" });
    sends.length = 0;
    try {
      await prisma.whatsappInstance.updateMany({ where: { tenantId, externalId: qrPrimary }, data: { status: "disconnected" } });
      expect(await sendManualMessage(conversation.id, "Resposta manual")).toMatchObject({ ok: false });
      expect(sends).toEqual([]);

      await prisma.whatsappInstance.updateMany({ where: { tenantId, externalId: qrPrimary }, data: { status: "connected" } });
      expect(await sendManualMessage(conversation.id, "Resposta manual")).toMatchObject({ ok: true });
      expect(sends).toEqual([{ externalId: qrPrimary, phone: contactPhone, text: "Resposta manual" }]);
      expect((await conversationOf(contactPhone))?.whatsappInstance?.unitId).toBe(primaryId);
    } finally {
      Object.assign(actor, previousActor);
      await prisma.whatsappInstance.updateMany({ where: { tenantId, externalId: qrPrimary }, data: { status: "connected" } });
    }
  });

  it("a agenda de uma unidade não bloqueia o horário da outra", async () => {
    const { agendaUnit } = await import("@/modules/units/units");
    const { hasConflictAnywhere } = await import("@/modules/scheduling/repository");
    const startsAt = new Date(Date.now() + 5 * 86_400_000);
    startsAt.setUTCHours(13, 0, 0, 0);
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    // Consulta sem unidade (de antes das unidades): é da principal.
    await prisma.appointment.create({ data: { tenantId, title: "Consulta da principal", startsAt, endsAt } });

    const primary = await agendaUnit(tenantId, primaryId);
    const branch = await agendaUnit(tenantId, branchId);
    expect(primary?.unitId).toBe(primaryId);
    expect(branch?.unitId).toBe(branchId);
    const tz = "America/Sao_Paulo";
    expect(await hasConflictAnywhere(tenantId, startsAt, endsAt, tz, undefined, undefined, primary)).toBe(true);
    expect(await hasConflictAnywhere(tenantId, startsAt, endsAt, tz, undefined, undefined, branch)).toBe(false);
    // Sem unidade informada, a conta inteira (o comportamento de antes).
    expect(await hasConflictAnywhere(tenantId, startsAt, endsAt, tz)).toBe(true);

    // Conta com uma unidade só: nada muda, a agenda é a da conta.
    const single = await prisma.tenant.create({ data: { name: `Uma unidade ${randomUUID().slice(0, 8)}`, onboardingCompleted: true } });
    tenants.push(single.id);
    expect(await agendaUnit(single.id, null)).toBeUndefined();
  });

  it("recorte das telas: quem atua numa unidade não sai dela, venha o ?unidade= que vier", async () => {
    const { resolveUnitScope, conversationWhereForUnits, appointmentWhereForUnits, setMemberUnits } = await import("@/modules/units/units");
    const agent = await prisma.user.create({ data: { tenantId, email: `atendente-${randomUUID().slice(0, 8)}@fechai.test`, role: "OWNER", teamRole: "AGENT" } });
    await setMemberUnits(tenantId, agent.id, [branchId]);

    const restricted = await resolveUnitScope(tenantId, { userId: agent.id, teamRole: "AGENT" }, primaryId);
    expect(restricted).toMatchObject({ selected: null, ids: [branchId], restricted: true });
    expect(restricted.units.map((u) => u.id)).toEqual([branchId]);

    const owner = await resolveUnitScope(tenantId, { userId: ownerId, teamRole: "OWNER" }, branchId);
    expect(owner).toMatchObject({ selected: branchId, ids: [branchId], restricted: false });
    expect((await resolveUnitScope(tenantId, { userId: ownerId, teamRole: "OWNER" })).ids).toBeNull();

    const branchConversations = await prisma.conversation.findMany({ where: { tenantId, AND: [conversationWhereForUnits(restricted)] }, select: { whatsappInstance: { select: { unitId: true } } } });
    expect(branchConversations.length).toBeGreaterThan(0);
    expect(branchConversations.every((c) => c.whatsappInstance?.unitId === branchId)).toBe(true);
    // A consulta da principal (sem unidade) não aparece na agenda da Filial.
    expect(await prisma.appointment.count({ where: { tenantId, AND: [appointmentWhereForUnits(restricted)] } })).toBe(0);
    expect(await prisma.appointment.count({ where: { tenantId, AND: [appointmentWhereForUnits({ ids: [primaryId], primaryId })] } })).toBeGreaterThan(0);
  });

  it("relatório operacional por unidade: só os contatos dos números da unidade", async () => {
    const { computePeriodReport, resolveRange } = await import("@/modules/reports/service");
    const range = resolveRange("hoje");
    const all = await computePeriodReport(tenantId, range);
    const branchOnly = await computePeriodReport(tenantId, range, { units: { ids: [branchId], primaryId } });
    const primaryOnly = await computePeriodReport(tenantId, range, { units: { ids: [primaryId], primaryId } });
    expect(branchOnly.kpis.leads).toBeGreaterThan(0);
    expect(primaryOnly.kpis.leads).toBeGreaterThan(0);
    expect(branchOnly.kpis.leads + primaryOnly.kpis.leads).toBe(all.kpis.leads);
  });

  it("liberar para a fila abre uma espera nova: o prazo do transbordo volta a contar", async () => {
    const { assumeConversation, releaseConversation } = await import("@/modules/crm/assignments");
    const contact = phone();
    await receive(qrPrimary, contact, "Quero falar com alguém");
    const conversation = await conversationOf(contact);
    await prisma.conversation.updateMany({ where: { id: conversation!.id, tenantId }, data: { needsHuman: true } });
    expect(await assumeConversation({ tenantId, conversationId: conversation!.id, userId: ownerId })).toBe("claimed");
    expect(await prisma.handoffNotice.count({ where: { tenantId, conversationId: conversation!.id, status: "waiting" } })).toBe(0);

    expect(await releaseConversation({ tenantId, conversationId: conversation!.id, actor: { kind: "user", userId: ownerId }, expectedUserId: ownerId, via: "panel" })).toBe("released");
    const waiting = await prisma.handoffNotice.findMany({ where: { tenantId, conversationId: conversation!.id, status: "waiting" }, select: { trigger: true } });
    expect(waiting).toEqual([{ trigger: "release" }]);
  });
});
