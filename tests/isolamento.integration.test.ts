import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * SEG-02: isolamento por conta no PostgreSQL de verdade.
 *
 * Duas contas (A e B) com agente, contato, conversa, consulta e disparo. A
 * pessoa da conta A chama as actions e rotas reais com ids da conta B e o teste
 * confere duas coisas: a resposta é "não encontrado" (ou vazia) e nada da conta
 * B mudou. A extensão de escopo (`lib/tenant-scope.ts`) roda em modo `throw`:
 * qualquer consulta do app sem `tenantId` derruba o teste.
 *
 * Mesma trava de segurança dos outros testes de integração: só roda com
 * `CRM_TEST_DATABASE_URL` (ou `TEST_DATABASE_URL`) num PostgreSQL local cujo
 * nome tenha "test".
 */

const actor = vi.hoisted(() => ({ tenantId: "", userId: "", email: "" }));
const sends = vi.hoisted(() => [] as unknown[]);

const session = () => ({ user: { id: actor.userId, email: actor.email, role: "OWNER", tenantId: actor.tenantId } });
vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({
  requireSession: vi.fn(async () => session()),
  requireTenant: vi.fn(async () => ({ session: session(), tenantId: actor.tenantId, member: {
    userId: actor.userId, tenantId: actor.tenantId, teamRole: "OWNER", actorUserId: actor.userId, impersonating: false,
  } })),
  requireOwner: vi.fn(async () => session()),
  requireSuperadmin: vi.fn(async () => { throw new Error("NEXT_REDIRECT"); }),
  requireGuest: vi.fn(),
}));
vi.mock("@/lib/require-product", () => ({
  requireProductAccess: vi.fn(async () => ({ session: session(), roles: { usesProduct: true, isAffiliate: false } })),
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
vi.mock("@/lib/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rate-limit")>()),
  rateLimit: vi.fn(async () => ({ allowed: true, remaining: 99, resetSeconds: 0 })),
}));
// Qualquer envio que escapasse para a conta B ficaria registrado aqui.
vi.mock("@/modules/whatsapp/meta-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/whatsapp/meta-config")>();
  const fake = {
    name: "evolution",
    isConfigured: () => true,
    sendMessage: async (...args: unknown[]) => { sends.push(args); return `msg-${randomUUID()}`; },
    sendGroupMessage: async (...args: unknown[]) => { sends.push(args); return `grp-${randomUUID()}`; },
  };
  return { ...actual, getWhatsAppProviderForInstance: (() => fake) as unknown as typeof actual.getWhatsAppProviderForInstance };
});

const testUrl = (process.env.CRM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL)?.trim();
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

type Account = { tenantId: string; userId: string; email: string; agentId: string; leadId: string; conversationId: string; appointmentId: string; campaignId: string };

describe.skipIf(!testUrl)("isolamento entre contas no PostgreSQL (SEG-02)", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let A: Account;
  let B: Account;

  beforeAll(async () => {
    if (!testUrl) throw new Error("Defina CRM_TEST_DATABASE_URL.");
    const target = new URL(testUrl);
    const databaseName = decodeURIComponent(target.pathname.slice(1));
    if (!["postgres:", "postgresql:"].includes(target.protocol) || !loopback.has(target.hostname)
      || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(databaseName)) {
      throw new Error("A base do teste de isolamento deve ser um PostgreSQL local de teste.");
    }
    const appUrl = process.env.DATABASE_URL;
    if (appUrl) {
      const app = new URL(appUrl);
      if (loopback.has(app.hostname) && (target.port || "5432") === (app.port || "5432") && target.pathname === app.pathname) {
        throw new Error("A base do teste precisa ser distinta de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    A = await seedAccount("A");
    B = await seedAccount("B");
    // B tem um contato a mais: os totais da conta A não podem enxergá-lo.
    await prisma.lead.create({ data: { tenantId: B.tenantId, phone: `55119${Date.now() % 100000000}`, name: "Extra B" } });
    act(A);
  }, 30_000);

  afterAll(async () => {
    try {
      if (prisma && A && B) await prisma.tenant.deleteMany({ where: { id: { in: [A.tenantId, B.tenantId] } } });
    } finally {
      await (await import("@/lib/prisma")).prisma.$disconnect();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  function act(account: Account) {
    actor.tenantId = account.tenantId;
    actor.userId = account.userId;
    actor.email = account.email;
  }

  async function seedAccount(label: string): Promise<Account> {
    const suffix = randomUUID().slice(0, 8);
    const tenant = await prisma.tenant.create({ data: { name: `Clínica ${label} ${suffix}`, metaWhatsappEnabled: true, onboardingCompleted: true } });
    const email = `isolamento-${label.toLowerCase()}-${suffix}@fechai.test`;
    const user = await prisma.user.create({ data: { tenantId: tenant.id, email, name: `Dono ${label}`, role: "OWNER" } });
    const agent = await prisma.agent.create({ data: { tenantId: tenant.id, name: `Agente ${label}`, isPrimary: true } });
    const lead = await prisma.lead.create({ data: { tenantId: tenant.id, phone: `55119${String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-8)}`, name: `Contato ${label}` } });
    const conversation = await prisma.conversation.create({
      data: { tenantId: tenant.id, leadId: lead.id, agentId: agent.id, whatsappProvider: "evolution", lastInboundAt: new Date(), whatsappInboundAt: new Date() },
    });
    await prisma.message.create({ data: { conversationId: conversation.id, role: "user", content: `Olá da conta ${label}` } });
    await prisma.whatsappInstance.create({ data: { tenantId: tenant.id, provider: "evolution", status: "connected", externalId: `qa-isolamento-${suffix}` } });
    const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const appointment = await prisma.appointment.create({
      data: { tenantId: tenant.id, agentId: agent.id, leadId: lead.id, title: `Avaliação ${label}`, startsAt, endsAt: new Date(startsAt.getTime() + 30 * 60 * 1000) },
    });
    const campaign = await prisma.broadcastCampaign.create({
      data: { tenantId: tenant.id, name: `Disparo ${label}`, phoneNumberId: `pn-${suffix}`, template: { name: "qa", language: "pt_BR" } },
    });
    return { tenantId: tenant.id, userId: user.id, email, agentId: agent.id, leadId: lead.id, conversationId: conversation.id, appointmentId: appointment.id, campaignId: campaign.id };
  }

  /** A chamada da conta A com id de B precisa falhar: resultado sem `ok` ou "não encontrado". */
  async function refused(call: () => Promise<unknown>) {
    try {
      const result = await call();
      if (result && typeof result === "object" && "ok" in result) expect((result as { ok: boolean }).ok).toBe(false);
      else expect(result ?? null).toBeNull();
    } catch (error) {
      expect(String(error instanceof Error ? error.message : error)).toMatch(/NEXT_NOT_FOUND|NEXT_REDIRECT|não encontrad/i);
    }
  }

  async function snapshotB() {
    const [conversation, lead, appointment, agent, campaign, messages] = await Promise.all([
      prisma.conversation.findFirst({ where: { id: B.conversationId, tenantId: B.tenantId }, select: { agentPaused: true, needsHuman: true, assignedUserId: true, isTest: true } }),
      prisma.lead.findFirst({ where: { id: B.leadId, tenantId: B.tenantId }, select: { name: true, status: true } }),
      prisma.appointment.findFirst({ where: { id: B.appointmentId, tenantId: B.tenantId }, select: { status: true, attendance: true, confirmedAt: true } }),
      prisma.agent.findFirst({ where: { id: B.agentId, tenantId: B.tenantId }, select: { name: true, enabled: true } }),
      prisma.broadcastCampaign.findFirst({ where: { id: B.campaignId, tenantId: B.tenantId }, select: { status: true } }),
      prisma.message.count({ where: { conversationId: B.conversationId } }),
    ]);
    return { conversation, lead, appointment, agent, campaign, messages };
  }

  it("Conversas: a conta A não altera, responde nem transfere conversa da B", async () => {
    const before = await snapshotB();
    const conversas = await import("@/app/(dashboard)/conversas/actions");
    await refused(() => conversas.resolveConversation(B.conversationId));
    await refused(() => conversas.setConversationAgentPaused(B.conversationId, true));
    await refused(() => conversas.sendManualMessage(B.conversationId, "mensagem que não pode sair"));
    await refused(() => conversas.transferConversation(B.conversationId, A.userId, ""));
    await refused(() => conversas.deleteTestConversation(B.conversationId));
    expect(await snapshotB()).toEqual(before);
    expect(sends).toEqual([]);
  });

  it("Contatos: a conta A não escreve para o contato nem edita os dados da B", async () => {
    const before = await snapshotB();
    const contatos = await import("@/app/(dashboard)/contatos/actions");
    await refused(() => contatos.sendMessageToContact(B.leadId, "mensagem que não pode sair"));
    const form = new FormData();
    form.set("leadId", B.leadId);
    form.set("name", "Nome trocado por outra conta");
    await refused(() => contatos.saveContactProfile(null, form));
    expect(await snapshotB()).toEqual(before);
    expect(sends).toEqual([]);
  });

  it("Agenda: a conta A não cancela, confirma nem marca comparecimento na consulta da B", async () => {
    const before = await snapshotB();
    const agenda = await import("@/app/(dashboard)/agenda/actions");
    await refused(() => agenda.cancelAppointmentAction(B.appointmentId));
    await refused(() => agenda.setConfirmedAction(B.appointmentId, true));
    await refused(() => agenda.setAttendanceAction(B.appointmentId, "attended"));
    expect(await snapshotB()).toEqual(before);
  });

  it("Agentes e exportação: o agente da B não existe para a conta A", async () => {
    const before = await snapshotB();
    const agentes = await import("@/app/(dashboard)/agentes/actions");
    await refused(() => agentes.renameAgent(B.agentId, "Agente trocado por outra conta"));
    await refused(() => agentes.setAgentEnabled(B.agentId, false));
    await refused(() => agentes.deleteAgent(B.agentId));
    const { GET } = await import("@/app/api/agents/[id]/export/route");
    const response = await GET(new Request("http://localhost/api/agents/x/export"), { params: Promise.resolve({ id: B.agentId }) });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Agente B");
    expect(await snapshotB()).toEqual(before);
  });

  it("Disparos: a conta A não lê, pausa nem cancela o disparo da B", async () => {
    const before = await snapshotB();
    const disparos = await import("@/app/(dashboard)/disparos/actions");
    await refused(() => disparos.getBroadcastCampaign(B.campaignId));
    await refused(() => disparos.cancelBroadcast(B.campaignId));
    await refused(() => disparos.pauseBroadcast(B.campaignId));
    await refused(() => disparos.discardBroadcastDraft(B.campaignId));
    expect(await snapshotB()).toEqual(before);
  });

  it("Relatórios: os totais da conta A contam só os dados dela", async () => {
    const { computeTenantReport } = await import("@/modules/reports/service");
    const reportA = await computeTenantReport(A.tenantId);
    const reportB = await computeTenantReport(B.tenantId);
    expect(reportA.leads).toBe(1);
    expect(reportB.leads).toBe(2);
    expect(reportA.conversations).toBe(1);
  });

  it("MCP: o token da conta A não lê o agente da B nem o lista", async () => {
    const { issueMcpToken } = await import("@/modules/agent-mcp/tokens");
    const issued = await issueMcpToken({ tenantId: A.tenantId, label: "isolamento", scopes: ["read"] });
    if (!issued.ok) throw new Error(issued.error);
    const { POST } = await import("@/app/api/mcp/route");
    const call = (body: unknown) => POST(new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${issued.issued.token}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    }));

    const config = await (await call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_agent_config", arguments: { agentId: B.agentId } } })).text();
    expect(config).not.toContain("Agente B");
    expect(config).toMatch(/isError"?\s*:\s*true|"error"/);

    const list = await (await call({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_agents", arguments: {} } })).text();
    expect(list).toContain(A.agentId);
    expect(list).not.toContain(B.agentId);
  });
});
