import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("fila de atendimento no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let prisma: typeof import("@/lib/prisma").prisma;
  let loadServiceQueue: typeof import("@/modules/service-queue/queue").loadServiceQueue;
  let closeConversationService: typeof import("@/modules/service-queue/close").closeConversationService;
  let assumeConversation: typeof import("@/modules/crm/assignments").assumeConversation;
  let conversationModule: typeof import("@/modules/agent-engine/conversation");

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    ({ loadServiceQueue } = await import("@/modules/service-queue/queue"));
    ({ closeConversationService } = await import("@/modules/service-queue/close"));
    ({ assumeConversation } = await import("@/modules/crm/assignments"));
    conversationModule = await import("@/modules/agent-engine/conversation");
  }, 15_000);

  afterAll(async () => {
    try {
      await prisma?.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function createAccount() {
    const { id } = await prisma.tenant.create({ data: { name: `Fila ${randomUUID()}`, status: "active" } });
    tenantIds.push(id);
    const user = await prisma.user.create({ data: { tenantId: id, name: "Ana", email: `${randomUUID()}@example.test`, teamRole: "OWNER" } });
    return { tenantId: id, userId: user.id };
  }

  async function contact(tenantId: string, phone: string, data: Record<string, unknown> = {}) {
    const lead = await prisma.lead.create({ data: { tenantId, phone } });
    return prisma.conversation.create({ data: { tenantId, leadId: lead.id, lastInboundAt: new Date(), ...data } });
  }

  const queue = async (tenantId: string) => Object.fromEntries(
    (await loadServiceQueue({ tenantId, unitScope: {} })).map((column) => [column.key, column]),
  );

  it("separa as colunas, ordena a espera e não mostra outra conta", async () => {
    const { tenantId, userId } = await createAccount();
    const other = await createAccount();
    const ai = await contact(tenantId, "5511940000101");
    await contact(tenantId, "5511940000102", { lastInboundAt: new Date(Date.now() - 3 * 86_400_000) });
    const recent = await contact(tenantId, "5511940000103", { needsHuman: true });
    const old = await contact(tenantId, "5511940000104", { needsHuman: true });
    const human = await contact(tenantId, "5511940000105", { agentPaused: true, assignedUserId: userId });
    await contact(tenantId, "5511940000106", { needsHuman: true, isTest: true });
    await contact(other.tenantId, "5511940000107", { needsHuman: true });
    await prisma.handoffNotice.createMany({ data: [
      { tenantId, conversationId: recent.id, trigger: "agent", createdAt: new Date(Date.now() - 60_000) },
      { tenantId, conversationId: old.id, trigger: "agent", createdAt: new Date(Date.now() - 3_600_000) },
    ] });

    const columns = await queue(tenantId);
    expect(columns.ai.cards.map(({ id }) => id)).toEqual([ai.id]);
    expect(columns.waiting.cards.map(({ id }) => id)).toEqual([old.id, recent.id]);
    expect(columns.human.cards).toMatchObject([{ id: human.id, attendant: { name: "Ana" } }]);
    expect(columns.closed.total).toBe(0);
  });

  it("encerra sem responder, não alcança outra conta e reabre quando o contato escreve", async () => {
    const { tenantId, userId } = await createAccount();
    const other = await createAccount();
    const conversation = await contact(tenantId, "5511940000201", { needsHuman: true });
    await prisma.handoffNotice.create({ data: { tenantId, conversationId: conversation.id, trigger: "agent" } });

    expect(await closeConversationService({ tenantId: other.tenantId, conversationId: conversation.id, userId: other.userId })).toBe("unavailable");
    expect(await assumeConversation({ tenantId, conversationId: conversation.id, userId })).toBe("claimed");
    expect(await closeConversationService({ tenantId, conversationId: conversation.id, userId })).toBe("closed");

    let columns = await queue(tenantId);
    expect(columns.closed.cards.map(({ id }) => id)).toEqual([conversation.id]);
    expect(columns.human.total + columns.waiting.total + columns.ai.total).toBe(0);
    expect(await prisma.handoffNotice.count({ where: { tenantId, status: { in: ["waiting", "assumed"] } } })).toBe(0);
    expect(await prisma.message.count({ where: { conversationId: conversation.id } })).toBe(0);

    await conversationModule.appendMessage(conversation.id, "user", "Oi de novo");
    columns = await queue(tenantId);
    expect(columns.ai.cards.map(({ id }) => id)).toEqual([conversation.id]);
    expect(columns.closed.total).toBe(0);
  });
});
