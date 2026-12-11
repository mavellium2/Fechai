import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("migração do CRM para os funis no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let prisma: typeof import("@/lib/prisma").prisma;
  let migration: typeof import("@/modules/opportunities/migration");
  let setCrmEnabled: typeof import("@/modules/crm/activation").setCrmEnabled;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    migration = await import("@/modules/opportunities/migration");
    ({ setCrmEnabled } = await import("@/modules/crm/activation"));
  }, 15_000);

  afterAll(async () => {
    try {
      await prisma?.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function account(crm = true) {
    const { id } = await prisma.tenant.create({ data: { name: `Migração ${randomUUID()}`, status: "active" } });
    tenantIds.push(id);
    if (crm) await setCrmEnabled(id, true);
    const stages = await prisma.pipelineStage.findMany({ where: { tenantId: id, pipeline: { key: "default" } } });
    const pipelineId = stages[0]?.pipelineId;
    let phone = 0;
    const lead = (stageId: string, data: Record<string, unknown> = {}) =>
      prisma.lead.create({ data: { tenantId: id, phone: `55119500${String(++phone).padStart(5, "0")}`, stageId, ...data } });
    const stage = (kind: string) => stages.find((item) => item.kind === kind)!.id;
    return { tenantId: id, pipelineId, lead, stage };
  }

  const snapshot = async (tenantId: string) => (await prisma.opportunity.findMany({
    where: { tenantId }, orderBy: { lead: { phone: "asc" } },
    select: { leadId: true, lossReason: true, lossNote: true, closedAt: true, stage: { select: { name: true } } },
  }));
  const crmState = (tenantId: string) => prisma.lead.findMany({ where: { tenantId }, orderBy: { phone: "asc" }, select: { id: true, stageId: true, status: true, updatedAt: true } });

  it("simula sem gravar, aplica sem mexer no CRM, repete sem duplicar e desfaz", async () => {
    const { tenantId, pipelineId, lead, stage } = await account();
    const custom = await prisma.pipelineStage.create({ data: { tenantId, pipelineId, name: "Aguardando convênio", color: "#6B7280", position: 20 } });
    const named = await prisma.pipelineStage.create({ data: { tenantId, pipelineId, name: "orçamento enviado", color: "#6B7280", position: 21 } });
    const fresh = await lead(stage("new"));
    await lead(stage("human"));
    const missed = await lead(stage("scheduled"));
    await prisma.appointment.create({ data: { tenantId, leadId: missed.id, title: "Avaliação", startsAt: new Date(Date.now() - 86_400_000), endsAt: new Date(Date.now() - 82_800_000), attendance: "no_show" } });
    await lead(stage("won"));
    const lost = await lead(stage("lost"));
    await prisma.leadTransition.create({ data: { tenantId, leadId: lost.id, dimension: "stage", source: "user", toStageId: stage("lost"), reason: "preco", lossReasonLabel: "Achou caro", lossReasonNote: "Vai juntar dinheiro" } });
    await lead(custom.id);
    await lead(named.id);
    await lead(stage("ai"), { disqualifiedAt: new Date(), disqualifiedReason: "spam" });
    await lead(stage("ai"), { isTest: true });
    const before = await crmState(tenantId);

    const preview = await migration.previewFunnelMigration(tenantId);
    if (typeof preview === "string") throw new Error(preview);
    expect(preview).toMatchObject({ total: 7, skipped: 1, create: 7, update: 0, remove: 0, migratedAt: null });
    expect(preview.rows.map(({ from, to, count }) => [from, to, count])).toEqual([
      ["Novo lead", "Novo interesse", 1], ["Em atendimento humano", "Atendimento com a equipe", 1], ["Agendado", "Faltou", 1],
      ["orçamento enviado", "Orçamento enviado", 1], ["Fechado", "Vai iniciar tratamento", 1], ["Perdido", "Retomar depois", 1],
      ["Aguardando convênio", "Aguardando convênio", 1],
    ]);
    expect(await prisma.opportunity.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.pipeline.count({ where: { tenantId } })).toBe(1);

    const [first, second] = await Promise.all([migration.applyFunnelMigration(tenantId), migration.applyFunnelMigration(tenantId)]);
    expect([first, second].map((result) => typeof result !== "string" && result.created).sort()).toEqual([0, 7]);
    const applied = await snapshot(tenantId);
    expect(applied.map(({ stage }) => stage.name)).toEqual(["Novo interesse", "Atendimento com a equipe", "Faltou", "Vai iniciar tratamento", "Retomar depois", "Aguardando convênio", "Orçamento enviado"]);
    expect(applied[4]).toMatchObject({ lossReason: "price", lossNote: "Achou caro — Vai juntar dinheiro" });
    expect(applied[4].closedAt).not.toBeNull();
    expect(await crmState(tenantId)).toEqual(before);

    // O CRM andou: rodar de novo realinha, sem criar outra.
    await prisma.lead.update({ where: { id: fresh.id, tenantId }, data: { stageId: stage("attended") } });
    expect(await migration.applyFunnelMigration(tenantId)).toMatchObject({ created: 0, updated: 1, removed: 0 });
    expect((await snapshot(tenantId))[0].stage.name).toBe("Compareceu");

    expect(await migration.undoFunnelMigration(tenantId)).toEqual({ removed: 7 });
    expect(await prisma.opportunity.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.pipeline.findMany({ where: { tenantId }, select: { key: true } })).toEqual([{ key: "default" }]);
    expect(await prisma.lead.count({ where: { tenantId } })).toBe(9);
    expect(await migration.undoFunnelMigration(tenantId)).toBe("not_migrated");
  }, 30_000);

  it("não migra sem CRM nem outro nicho, e uma conta não alcança a outra", async () => {
    const off = await account(false);
    expect(await migration.applyFunnelMigration(off.tenantId)).toBe("crm_disabled");

    const other = await account();
    await prisma.tenantProfile.create({ data: { tenantId: other.tenantId, niche: "imobiliaria" } });
    expect(await migration.previewFunnelMigration(other.tenantId)).toBe("niche");

    const a = await account();
    const b = await account();
    await a.lead(a.stage("new"));
    await b.lead(b.stage("new"));
    await migration.applyFunnelMigration(a.tenantId);
    await migration.applyFunnelMigration(b.tenantId);
    await migration.undoFunnelMigration(a.tenantId);
    expect(await prisma.opportunity.count({ where: { tenantId: b.tenantId } })).toBe(1);
  }, 30_000);
});
