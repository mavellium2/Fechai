import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const productAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/require-product", () => ({ requireProductAccess: productAccess }));

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("funis de oportunidades no PostgreSQL", () => {
  const tenantIds: string[] = [];
  let prisma: typeof import("@/lib/prisma").prisma;
  let funnels: typeof import("@/modules/opportunities/funnels");
  let setCrmEnabled: typeof import("@/modules/crm/activation").setCrmEnabled;
  let setLeadStage: typeof import("@/modules/crm/lead-stage").setLeadStage;
  let getCrmBoard: typeof import("@/modules/crm/board").getCrmBoard;
  let getOrCreateConversation: typeof import("@/modules/agent-engine/conversation").getOrCreateConversation;

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    funnels = await import("@/modules/opportunities/funnels");
    ({ setCrmEnabled } = await import("@/modules/crm/activation"));
    ({ setLeadStage } = await import("@/modules/crm/lead-stage"));
    ({ getCrmBoard } = await import("@/modules/crm/board"));
    ({ getOrCreateConversation } = await import("@/modules/agent-engine/conversation"));
  }, 15_000);

  afterAll(async () => {
    try {
      await prisma?.tenant.deleteMany({ where: { id: { in: tenantIds } } });
      expect(await prisma?.opportunity.count({ where: { tenantId: { in: tenantIds } } })).toBe(0);
    } finally {
      await prisma?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  async function createTenant(niche?: string) {
    const { id } = await prisma.tenant.create({ data: { name: `Funis ${randomUUID()}`, status: "active" } });
    tenantIds.push(id);
    if (niche) await prisma.tenantProfile.create({ data: { tenantId: id, niche } });
    return id;
  }

  const funnelsOf = (tenantId: string) => prisma.pipeline.findMany({
    where: { tenantId, kind: { not: null } }, orderBy: { position: "asc" },
    include: { stages: { orderBy: { position: "asc" } } },
  });

  it("cria os quatro funis uma vez só, mesmo em chamadas simultâneas", async () => {
    const tenantId = await createTenant();
    await Promise.all([funnels.provisionDefaultFunnels(tenantId), funnels.provisionDefaultFunnels(tenantId)]);
    const created = await funnelsOf(tenantId);
    expect(created.map(({ name }) => name)).toEqual(["Primeira avaliação", "Tratamento", "Retorno", "Reativação"]);
    expect(created[0].stages.map(({ name }) => name)).toEqual(["Novo interesse", "Atendimento com a IA", "Aguardando a equipe",
      "Atendimento com a equipe", "Avaliação agendada", "Faltou", "Compareceu", "Orçamento enviado", "Vai iniciar tratamento", "Retomar depois"]);
    expect(created.map(({ stages }) => stages.length)).toEqual([10, 3, 5, 5]);
    expect(created.flatMap(({ stages }) => stages).every(({ kind }) => kind === null)).toBe(true);

    const stage = created[0].stages[0];
    await prisma.pipelineStage.update({ where: { id: stage.id }, data: { name: "Interesse novo" } });
    expect(await funnels.provisionDefaultFunnels(tenantId)).toEqual([]);
    expect((await funnelsOf(tenantId))[0].stages.map(({ name }) => name)[0]).toBe("Interesse novo");
    expect(await prisma.pipelineStage.count({ where: { tenantId } })).toBe(23);
  });

  it("não cria funis de clínica em conta de outro nicho", async () => {
    const tenantId = await createTenant("imobiliaria");
    expect(await funnels.provisionDefaultFunnels(tenantId)).toEqual([]);
    expect(await funnelsOf(tenantId)).toEqual([]);
  });

  it("não muda o quadro atual nem deixa o lead entrar num funil novo", async () => {
    const tenantId = await createTenant("odontologia");
    await funnels.provisionDefaultFunnels(tenantId);
    await setCrmEnabled(tenantId, true);
    productAccess.mockResolvedValue({ session: { user: { tenantId, role: "OWNER" } } });
    const { lead } = await getOrCreateConversation(tenantId, "5511940000077");
    const board = await getCrmBoard({});
    expect(board.pipeline.name).toBe("Pipeline odontológico");
    expect(board.columns).toHaveLength(8);

    const [first] = await funnelsOf(tenantId);
    expect(await setLeadStage({ tenantId, leadId: lead.id, stageId: first.stages[1].id, source: "system" })).toBe("not_found");
  });

  it("guarda várias oportunidades por contato, sem alcançar outra conta", async () => {
    const tenantId = await createTenant();
    const otherTenant = await createTenant();
    await funnels.provisionDefaultFunnels(tenantId);
    await funnels.provisionDefaultFunnels(otherTenant);
    const lead = await prisma.lead.create({ data: { tenantId, phone: "5511940000078" } });
    const [first, treatment] = await funnelsOf(tenantId);
    const [foreign] = await funnelsOf(otherTenant);

    const implant = await prisma.opportunity.create({ data: { tenantId, leadId: lead.id, stageId: first.stages[0].id, title: "Implante" } });
    const whitening = await prisma.opportunity.create({
      data: { tenantId, leadId: lead.id, stageId: treatment.stages[0].id, title: "Clareamento", previousOpportunityId: implant.id },
    });
    expect(await prisma.opportunity.count({ where: { tenantId, leadId: lead.id } })).toBe(2);
    await expect(prisma.opportunity.create({ data: { tenantId, leadId: lead.id, stageId: foreign.stages[0].id, title: "Outra conta" } })).rejects.toThrow();

    await prisma.opportunity.delete({ where: { id: implant.id, tenantId } });
    expect((await prisma.opportunity.findFirstOrThrow({ where: { id: whitening.id, tenantId } })).previousOpportunityId).toBeNull();
    await prisma.lead.delete({ where: { id: lead.id, tenantId } });
    expect(await prisma.opportunity.count({ where: { tenantId } })).toBe(0);
  });
});
