import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("próximo contato no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let prisma: typeof import("@/lib/prisma").prisma;
  let editCrmLead: typeof import("@/modules/crm/lead-detail-actions").editCrmLead;
  let loadContactList: typeof import("@/modules/contacts/list").loadContactList;
  let setCrmEnabled: typeof import("@/modules/crm/activation").setCrmEnabled;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    ({ editCrmLead } = await import("@/modules/crm/lead-detail-actions"));
    ({ loadContactList } = await import("@/modules/contacts/list"));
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
    const { id: tenantId } = await prisma.tenant.create({ data: { name: `Próximo ${randomUUID()}`, status: "active" } });
    tenantIds.push(tenantId);
    await setCrmEnabled(tenantId, true);
    const user = await prisma.user.create({ data: { tenantId, email: `${randomUUID()}@teste.local`, name: "Ana", passwordHash: "x" } });
    const stage = await prisma.pipelineStage.findFirstOrThrow({ where: { tenantId, kind: "new", pipeline: { key: "default" } } });
    const lead = await prisma.lead.create({ data: { tenantId, phone: "5511960000001", stageId: stage.id } });
    const list = () => loadContactList({ tenantId, scope: undefined, search: "", showCrm: true, funnels: false, tab: "todos", withoutNext: "all" });
    const tasks = () => prisma.leadTask.findMany({ where: { tenantId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    return { tenantId, userId: user.id, leadId: lead.id, list, tasks };
  }

  const input = { text: "Ligar", dueAt: new Date("2099-01-10T12:00:00Z"), assignedUserId: null, channel: "call" as const };

  it("marca, reagenda, conclui deixando o seguinte e cancela", async () => {
    const a = await account();
    expect((await a.list()).withoutNext.all).toBe(1);
    expect(await editCrmLead(a.tenantId, a.leadId, { kind: "createTask", ...input }, a.userId)).toBe("ok");
    expect((await a.list()).withoutNext.all).toBe(0);

    const [first] = await a.tasks();
    const dueAt = new Date("2099-02-01T12:00:00Z");
    expect(await editCrmLead(a.tenantId, a.leadId, { kind: "rescheduleTask", taskId: first.id, ...input, dueAt, channel: "whatsapp" }, a.userId)).toBe("ok");
    expect((await a.tasks())[0]).toMatchObject({ dueAt, channel: "whatsapp", completedAt: null, result: null });

    const complete = { kind: "completeTask" as const, taskId: first.id, next: { ...input, text: "Retornar" } };
    expect(await editCrmLead(a.tenantId, a.leadId, complete, a.userId)).toBe("ok");
    // O segundo clique não cria outro seguinte.
    expect(await editCrmLead(a.tenantId, a.leadId, complete, a.userId)).toBe("ok");
    const after = await a.tasks();
    expect(after.map(({ text, result }) => [text, result])).toEqual([["Ligar", "done"], ["Retornar", null]]);
    expect(await editCrmLead(a.tenantId, a.leadId, { kind: "rescheduleTask", taskId: first.id, ...input }, a.userId)).toBe("unavailable");

    expect(await editCrmLead(a.tenantId, a.leadId, { kind: "cancelTask", taskId: after[1].id }, a.userId)).toBe("ok");
    expect((await a.tasks())[1]).toMatchObject({ result: "canceled", completedAt: expect.any(Date) });
    expect((await a.list()).withoutNext.all).toBe(1);

    const trail = await prisma.auditLog.findMany({ where: { tenantId: a.tenantId, event: "crm.task_changed" }, select: { meta: true } });
    expect(trail.map(({ meta }) => (meta as { action: string }).action).sort()).toEqual(["cancel", "complete", "create", "create", "reschedule"]);
  });

  it("não alcança tarefa nem responsável de outra conta", async () => {
    const a = await account();
    const b = await account();
    await editCrmLead(a.tenantId, a.leadId, { kind: "createTask", ...input }, a.userId);
    const [task] = await a.tasks();
    expect(await editCrmLead(b.tenantId, b.leadId, { kind: "cancelTask", taskId: task.id }, b.userId)).toBe("unavailable");
    expect(await editCrmLead(a.tenantId, a.leadId, { kind: "completeTask", taskId: task.id, next: { ...input, assignedUserId: b.userId } }, a.userId)).toBe("unavailable");
    expect((await a.tasks())[0].completedAt).toBeNull();
  });
});
