import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// O quadro importa a guarda do CRM; os testes não passam por sessão.
vi.mock("@/auth", () => ({ auth: async () => null }));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("quadro com funis no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let prisma: typeof import("@/lib/prisma").prisma;
  let migration: typeof import("@/modules/opportunities/migration");
  let service: typeof import("@/modules/opportunities/service");
  let board: typeof import("@/modules/opportunities/board");
  let moveLeadToStage: typeof import("@/modules/crm/automatic-stage").moveLeadToStage;
  let editCrmStages: typeof import("@/modules/crm/stage-settings").editCrmStages;
  let setAppointmentAttendance: typeof import("@/modules/scheduling/repository").setAppointmentAttendance;
  let setCrmEnabled: typeof import("@/modules/crm/activation").setCrmEnabled;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    migration = await import("@/modules/opportunities/migration");
    service = await import("@/modules/opportunities/service");
    board = await import("@/modules/opportunities/board");
    ({ moveLeadToStage } = await import("@/modules/crm/automatic-stage"));
    ({ editCrmStages } = await import("@/modules/crm/stage-settings"));
    ({ setAppointmentAttendance } = await import("@/modules/scheduling/repository"));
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
    const { id: tenantId } = await prisma.tenant.create({ data: { name: `Quadro ${randomUUID()}`, status: "active" } });
    tenantIds.push(tenantId);
    await setCrmEnabled(tenantId, true);
    const user = await prisma.user.create({ data: { tenantId, email: `${randomUUID()}@teste.local`, name: "Ana", passwordHash: "x" } });
    const stages = await prisma.pipelineStage.findMany({ where: { tenantId, pipeline: { key: "default" } } });
    const stage = (kind: string) => stages.find((item) => item.kind === kind)!.id;
    let phone = 0;
    const lead = (kind = "new") => prisma.lead.create({ data: { tenantId, phone: `55119600${String(++phone).padStart(5, "0")}`, stageId: stage(kind) } });
    const current = (leadId: string, key = "first_visit") => prisma.opportunity.findFirstOrThrow({
      where: { tenantId, leadId, stage: { pipeline: { key } } }, orderBy: [{ openedAt: "desc" }, { id: "desc" }], include: { stage: true },
    });
    const column = (systemKey: string, key = "first_visit") => prisma.pipelineStage.findFirstOrThrow({ where: { tenantId, systemKey, pipeline: { key } } });
    const leadKind = async (id: string) => (await prisma.lead.findFirstOrThrow({ where: { id, tenantId }, include: { stage: true } })).stage!.kind;
    return { tenantId, userId: user.id, lead, current, column, leadKind };
  }

  it("liga só depois de migrar e trava aplicar e desfazer enquanto ligado", async () => {
    const a = await account();
    expect(await migration.setFunnelBoard(a.tenantId, true)).toBe("not_migrated");
    await a.lead();
    await migration.applyFunnelMigration(a.tenantId);
    expect(await migration.setFunnelBoard(a.tenantId, true)).toBe("changed");
    expect(await migration.applyFunnelMigration(a.tenantId)).toBe("board_enabled");
    expect(await migration.undoFunnelMigration(a.tenantId)).toBe("board_enabled");
    expect(await migration.setFunnelBoard(a.tenantId, false)).toBe("changed");
    expect(await migration.undoFunnelMigration(a.tenantId)).toEqual({ removed: 1 });
  }, 30_000);

  it("move com motivo e lembrete, mantém o atendimento e leva a etapa que os relatórios leem", async () => {
    const a = await account();
    const person = await a.lead();
    const conversation = await prisma.conversation.create({ data: { tenantId: a.tenantId, leadId: person.id, agentPaused: true, assignedUserId: a.userId } });
    await migration.applyFunnelMigration(a.tenantId);
    await migration.setFunnelBoard(a.tenantId, true);
    const first = await a.current(person.id);
    const later = await a.column("resume_later");
    const move = { tenantId: a.tenantId, userId: a.userId, opportunityId: first.id, expectedStageId: first.stageId, stageId: later.id };

    expect(await service.moveOpportunity(move)).toEqual({ status: "loss_required" });
    expect(await service.moveOpportunity({ ...move, pause: { reason: "price", note: "", nextContactOn: "2000-01-01" } })).toEqual({ status: "date_required" });
    const other = await account();
    expect(await service.moveOpportunity({ ...move, tenantId: other.tenantId })).toEqual({ status: "not_found" });
    expect((await service.moveOpportunity({ ...move, pause: { reason: "price", note: "Vai juntar", nextContactOn: "2099-03-10" } })).status).toBe("moved");
    expect(await service.moveOpportunity({ ...move, stageId: (await a.column("talking")).id })).toEqual({ status: "conflict" });
    expect(await a.current(person.id)).toMatchObject({ lossReason: "price", lossNote: "Vai juntar" });
    expect(await a.leadKind(person.id)).toBe("lost");
    const task = await prisma.leadTask.findFirstOrThrow({ where: { tenantId: a.tenantId, leadId: person.id } });
    expect(task.text).toContain("Preço");
    expect(task.dueAt.toISOString()).toBe("2099-03-10T12:00:00.000Z");
    expect(task.opportunityId).toBe((await a.current(person.id)).id);
    expect(await prisma.conversation.findFirstOrThrow({ where: { id: conversation.id, tenantId: a.tenantId } }))
      .toMatchObject({ agentPaused: true, assignedUserId: a.userId });

    const won = await a.column("starting_treatment");
    await service.moveOpportunity({ ...move, expectedStageId: later.id, stageId: won.id });
    expect(await a.current(person.id)).toMatchObject({ lossReason: null });
    expect(await a.leadKind(person.id)).toBe("won");
    const treatment = await service.createOpportunity({ tenantId: a.tenantId, userId: a.userId, leadId: person.id, funnelKey: "treatment", title: "Implante", previousOpportunityId: first.id });
    expect(treatment.status).toBe("created");
    const opened = await a.current(person.id, "treatment");
    await service.moveOpportunity({ tenantId: a.tenantId, userId: a.userId, opportunityId: opened.id, expectedStageId: opened.stageId, stageId: (await a.column("completed", "treatment")).id });
    expect(await a.leadKind(person.id)).toBe("won");
    expect(await service.createOpportunity({ tenantId: other.tenantId, userId: other.userId, leadId: person.id, funnelKey: "first_visit", title: "x" })).toEqual({ status: "not_found" });
  }, 30_000);

  it("contato novo entra sozinho e a agenda leva até avaliação, falta e comparecimento", async () => {
    const a = await account();
    await migration.applyFunnelMigration(a.tenantId);
    await migration.setFunnelBoard(a.tenantId, true);
    const person = await a.lead();
    expect(await migration.ensureLeadOpportunities(a.tenantId)).toBe(1);
    expect(await migration.ensureLeadOpportunities(a.tenantId)).toBe(0);
    expect((await a.current(person.id)).stage.systemKey).toBe("new_interest");
    const list = await board.listFunnelCards({ tenantId: a.tenantId, params: {}, stageId: (await a.column("new_interest")).id, cursor: "inexistente" });
    expect(list.cards).toEqual([]);

    await moveLeadToStage(a.tenantId, person.id, "ai", "ai", { reason: "agent_reply", key: randomUUID() });
    expect((await a.current(person.id)).stage.systemKey).toBe("talking");
    const appointment = await prisma.appointment.create({ data: { tenantId: a.tenantId, leadId: person.id, title: "Avaliação", startsAt: new Date(Date.now() - 7_200_000), endsAt: new Date(Date.now() - 3_600_000) } });
    await moveLeadToStage(a.tenantId, null, "scheduled", "system", { reason: "appointment_booked", key: randomUUID(), appointmentId: appointment.id });
    expect((await a.current(person.id)).stage.systemKey).toBe("scheduled");
    await setAppointmentAttendance(a.tenantId, appointment.id, "no_show", new Date());
    expect((await a.current(person.id)).stage.systemKey).toBe("no_show");
    await setAppointmentAttendance(a.tenantId, appointment.id, "attended", new Date());
    expect((await a.current(person.id)).stage.systemKey).toBe("attended");
    await moveLeadToStage(a.tenantId, person.id, "ai", "ai", { reason: "agent_reply", key: randomUUID() });
    expect((await a.current(person.id)).stage.systemKey).toBe("attended");
  }, 30_000);

  it("a coluna padrão fica; a extra pode ser arquivada levando quem está nela", async () => {
    const a = await account();
    const person = await a.lead();
    await migration.applyFunnelMigration(a.tenantId);
    await migration.setFunnelBoard(a.tenantId, true);
    const actor = { tenantId: a.tenantId, userId: a.userId };
    const talking = await a.column("talking");
    expect(await editCrmStages(actor, { intent: "archive", stageId: talking.id, destinationId: "" }, "first_visit")).toBe("system_stage");
    expect(await editCrmStages(actor, { intent: "create", name: "Aguardando convênio" }, "first_visit")).toBe("changed");
    const extra = await prisma.pipelineStage.findFirstOrThrow({ where: { tenantId: a.tenantId, name: "Aguardando convênio" } });
    await prisma.opportunity.updateMany({ where: { tenantId: a.tenantId, leadId: person.id }, data: { stageId: extra.id } });
    expect(await editCrmStages(actor, { intent: "archive", stageId: extra.id, destinationId: "" }, "first_visit")).toBe("destination");
    expect(await editCrmStages(actor, { intent: "archive", stageId: extra.id, destinationId: talking.id }, "first_visit")).toBe("changed");
    expect((await a.current(person.id)).stageId).toBe(talking.id);
  }, 30_000);
});
