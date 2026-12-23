import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const mock = vi.hoisted(() => ({
  memberUnitScope: vi.fn(),
  prisma: {
    lead: { findFirst: vi.fn() },
    conversation: { findFirst: vi.fn() },
    message: { findMany: vi.fn() },
    appointment: { findMany: vi.fn() },
    satisfactionSurvey: { findMany: vi.fn() },
    opportunity: { findMany: vi.fn() },
    patient: { findMany: vi.fn() },
    clinicorpRecord: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mock.prisma }));
vi.mock("@/modules/units/units", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/units/units")>()),
  memberUnitScope: mock.memberUnitScope,
}));

import { prepareContactPrivacyExport } from "@/modules/contacts/privacy-export";

const tenantId = "clinica-a";
const leadId = "contato-a";
const member: Member = {
  tenantId, teamRole: "VIEWER", extraPermissions: ["pacientes:lgpd"],
  userId: "atendente-a", actorUserId: "atendente-a", impersonating: false,
};
const now = new Date("2026-12-07T15:00:00Z");
const lead = { id: leadId, name: "Nome de teste", phone: "5511920001100", optOutAt: null, createdAt: now };

async function readExport() {
  const prepared = await prepareContactPrivacyExport(tenantId, member, leadId);
  if (!prepared) throw new Error("Contato de teste não encontrado");
  let json = "";
  for await (const chunk of prepared.chunks()) json += chunk;
  return { data: JSON.parse(json), json };
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.memberUnitScope.mockResolvedValue({ ids: ["filial"], primaryId: "principal" });
  mock.prisma.lead.findFirst.mockResolvedValue(lead);
  mock.prisma.conversation.findFirst.mockResolvedValue({
    updatedAt: now, closedAt: null, lastInboundAt: now, followUpReason: "stop",
  });
  mock.prisma.message.findMany.mockResolvedValue([]);
  mock.prisma.appointment.findMany.mockResolvedValue([]);
  mock.prisma.satisfactionSurvey.findMany.mockResolvedValue([]);
  mock.prisma.opportunity.findMany.mockResolvedValue([]);
  mock.prisma.patient.findMany.mockResolvedValue([]);
  mock.prisma.clinicorpRecord.findMany.mockResolvedValue([]);
});

describe("exportação individual do contato", () => {
  it("aplica conta, unidade, situação e vínculo de cada coleção até o último lote", async () => {
    const messages = Array.from({ length: 251 }, (_, i) => ({
      id: String(i + 1).padStart(3, "0"), role: "user", content: "Texto de teste", audioSeconds: null,
      audioUrl: i === 0 ? "private:voz/caminho-interno" : null, createdAt: now,
    }));
    mock.prisma.message.findMany.mockResolvedValueOnce(messages.slice(0, 250)).mockResolvedValueOnce(messages.slice(250));

    const { data, json } = await readExport();
    expect(data.metadata).toMatchObject({ version: 1, requiresReview: true });
    expect(data.completed).toBe(true);
    expect(data.counts.messages).toBe(251);
    expect(data.messages).toHaveLength(251);
    expect(data.messages[0]).toEqual({
      role: "user", content: "Texto de teste", createdAt: now.toISOString(), audioSeconds: null, hasAudio: true,
    });
    expect(data.contact.optedOut).toBe(true);
    expect(json).not.toContain("private:voz/");
    expect(json).not.toContain("followUpReason");

    const contactScope = {
      id: leadId, tenantId, isTest: false, tenant: { status: "active" },
      conversation: { is: { OR: [{ whatsappInstance: { unitId: { in: ["filial"] } } }, { instagramConnection: { unitId: { in: ["filial"] } } }] } },
    };
    expect(mock.prisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: contactScope }));
    const conversation = { tenantId, leadId, isTest: false, lead: contactScope };
    expect(mock.prisma.message.findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      take: 250, orderBy: { id: "asc" }, where: { id: { gt: "250" }, role: { in: ["user", "assistant"] }, conversation },
    }));
    expect(mock.prisma.appointment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId, leadId, lead: contactScope, unitId: { in: ["filial"] },
        AND: [{ OR: [{ conversationId: null }, { conversation }] }] },
    }));
    expect(mock.prisma.satisfactionSurvey.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId, isTest: false, conversation }),
    }));
    expect(mock.prisma.opportunity.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId, leadId, lead: contactScope },
    }));
  });

  it("só inclui consultas com identificação compatível e não expõe dados internos", async () => {
    const appointment = {
      createdAt: now, startsAt: now, endsAt: now, status: "done", attendance: "unknown",
      kind: "evaluation", confirmedAt: null, rescheduledAt: null, notes: "nota interna de teste",
    };
    mock.prisma.appointment.findMany.mockResolvedValue([
      { ...appointment, id: "c1", patientName: "  NOME  DE teste " },
      { ...appointment, id: "c2", patientName: "Outra pessoa" },
      { ...appointment, id: "c3", patientName: null },
    ]);
    mock.prisma.satisfactionSurvey.findMany.mockResolvedValue([{
      id: "s1", rating: 5, ratedAt: now, comment: "feedback de teste", commentAt: now,
      commentAudioUrl: "https://example.test/audio-interno",
    }]);
    mock.prisma.opportunity.findMany.mockResolvedValue([{
      id: "o1", valueCents: 500, openedAt: now, closedAt: null, lossNote: "nota interna de teste",
      stage: { outcome: "open", pipeline: { kind: "first_visit" } },
    }]);

    const { data, json } = await readExport();
    expect(data.appointments).toHaveLength(1);
    expect(data.appointments[0]).toMatchObject({ kind: "evaluation", status: "scheduled", attendance: "attended" });
    expect(data.counts.appointmentsForReview).toBe(2);
    expect(data.satisfactionResponses).toHaveLength(1);
    expect(data.satisfactionResponses[0]).toMatchObject({ rating: 5, hasAudio: true });
    expect(data.opportunities[0]).toMatchObject({ funnel: "first_visit", status: "open", valueCents: 500 });
    for (const excluded of ["Outra pessoa", "nota interna de teste", "https://example.test/audio-interno", "patientName"]) {
      expect(json).not.toContain(excluded);
    }
  });

  it("inclui o cadastro importado só da própria pessoa e separa o de quem divide o número", async () => {
    mock.prisma.patient.findMany.mockResolvedValue([
      { id: "p1", name: "Nome de Teste", email: "a@example.test", createdAt: now },
      { id: "p2", name: "Filho da pessoa", email: "b@example.test", createdAt: now },
    ]);
    mock.prisma.clinicorpRecord.findMany.mockResolvedValue([
      { id: "r1", patientName: "nome de teste", kind: "consulta", title: "Limpeza", happenedAt: now, status: "realizada" },
      { id: "r2", patientName: "Filho da pessoa", kind: "consulta", title: "Canal", happenedAt: now, status: "realizada" },
    ]);
    const { data, json } = await readExport();
    expect(data.patients).toEqual([{ name: "Nome de Teste", email: "a@example.test", createdAt: now.toISOString() }]);
    expect(data.clinicalHistory).toHaveLength(1);
    expect(data.counts).toMatchObject({ patients: 1, clinicalHistory: 1, importedForReview: 2 });
    expect(json).not.toContain("Filho da pessoa");
    for (const { findMany } of [mock.prisma.patient, mock.prisma.clinicorpRecord]) {
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId, leadId }) }));
    }
  });

  it("recusa conta divergente antes de ler o banco e retorna ausente para contato fora do recorte", async () => {
    await expect(prepareContactPrivacyExport("outra-conta", member, leadId)).resolves.toBeNull();
    await expect(prepareContactPrivacyExport(tenantId, undefined as unknown as Member, leadId)).resolves.toBeNull();
    expect(mock.memberUnitScope).not.toHaveBeenCalled();
    expect(mock.prisma.lead.findFirst).not.toHaveBeenCalled();

    mock.prisma.lead.findFirst.mockResolvedValue(null);
    await expect(prepareContactPrivacyExport(tenantId, member, "fora-do-escopo")).resolves.toBeNull();
    expect(mock.prisma.conversation.findFirst).not.toHaveBeenCalled();
    expect(mock.prisma.message.findMany).not.toHaveBeenCalled();
  });

  it("não marca como concluído um arquivo interrompido depois do início", async () => {
    mock.prisma.message.findMany.mockRejectedValue(new Error("erro de teste"));
    const prepared = await prepareContactPrivacyExport(tenantId, member, leadId);
    const parts: string[] = [];
    const read = async () => {
      for await (const part of prepared!.chunks()) parts.push(part);
    };
    await expect(read()).rejects.toThrow("erro de teste");
    expect(parts.join("")).not.toContain("\"completed\":true");
  });
});
