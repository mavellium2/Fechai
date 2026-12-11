import { beforeEach, describe, expect, it, vi } from "vitest";

/** Clinicorp movendo o CRM: dados fictícios. */
const mocks = vi.hoisted(() => ({
  move: vi.fn(), follow: vi.fn(),
  leads: vi.fn(), stage: vi.fn(), createOpportunity: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { lead: { findMany: mocks.leads }, pipelineStage: { findFirst: mocks.stage }, opportunity: { createMany: mocks.createOpportunity } },
}));
vi.mock("@/modules/crm/automatic-stage", () => ({ moveLeadToStage: mocks.move }));
vi.mock("@/modules/opportunities/follow", () => ({ followFunnelEvent: mocks.follow }));

import { followColumn } from "@/modules/opportunities/migration-map";
import { reflectInCrm } from "@/modules/scheduling/clinicorp-funnel";

const change = (kind: "consulta" | "orcamento", status: string, day: string) => ({
  leadId: "l1",
  record: { kind, status, externalId: `${kind}-${day}`, happenedAt: new Date(`${day}T12:00:00Z`), title: "Implante", patientName: null, valueCents: 350000 },
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.leads.mockResolvedValue([{ id: "l1", createdAt: new Date("2026-11-01T00:00:00Z") }]);
  mocks.stage.mockResolvedValue({ id: "em-tratamento" });
});

describe("Clinicorp no CRM", () => {
  it("compareceu e fechou: avança em ordem e abre o tratamento", async () => {
    await reflectInCrm("t1", [change("orcamento", "aprovado", "2026-11-10"), change("consulta", "realizada", "2026-11-05")]);
    expect(mocks.move.mock.calls.map((c) => c[2])).toEqual(["attended", "won"]);
    expect(mocks.createOpportunity).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: "t1", leadId: "l1", valueCents: 350000, externalProvider: "clinicorp" }), skipDuplicates: true,
    }));
  });

  it("o que aconteceu antes de a pessoa virar contato não move ninguém", async () => {
    await reflectInCrm("t1", [change("orcamento", "aprovado", "2026-03-10")]);
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.createOpportunity).not.toHaveBeenCalled();
  });

  it("falta e orçamento enviado vão para as colunas próprias", async () => {
    await reflectInCrm("t1", [change("consulta", "faltou", "2026-11-05"), change("orcamento", "aberto", "2026-11-12")]);
    expect(mocks.follow.mock.calls.map((c) => c[2])).toEqual(["no_show", "quote_sent"]);
  });

  it("no funil, venda e orçamento só avançam", () => {
    expect(followColumn("attended", "quote_sent")).toBe("quote_sent");
    expect(followColumn("quote_sent", "won")).toBe("starting_treatment");
    expect(followColumn("starting_treatment", "quote_sent")).toBeNull();
    expect(followColumn("starting_treatment", "won")).toBeNull();
  });
});
