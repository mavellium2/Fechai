import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listClinicorpAgenda: vi.fn(), listClinicorpEstimates: vi.fn(), listClinicorpRegistered: vi.fn(),
  getClinicorpPatient: vi.fn(), CLINICORP_UNNAMED_PATIENT: "Sem nome",
}));
vi.mock("@/modules/scheduling/clinicorp", () => api);
vi.mock("@/lib/redis", () => ({ redis: {} }));

const url = process.env.CLINICORP_HISTORY_TEST_URL;
it.skipIf(!url)("importa por código dentro da conta e relê sem duplicar ou movimentar o CRM", async () => {
  const target = new URL(url!);
  if (!["localhost", "127.0.0.1"].includes(target.hostname) || !target.pathname.endsWith("_test") ||
    !["postgres:", "postgresql:"].includes(target.protocol)) throw Error("Use PostgreSQL local de teste.");
  vi.stubEnv("DATABASE_URL", url);
  const { prisma } = await import("@/lib/prisma");
  const { EMPTY_ASSUMPTIONS } = await import("@/modules/reports/monthly-config");
  const { importHistoryStep } = await import("@/modules/scheduling/clinicorp-history");
  const { clinicorpImportStatus } = await import("@/modules/scheduling/clinicorp-import-status");
  const tenantId = randomUUID();
  const other = randomUUID();
  const now = new Date("2026-12-15T13:00:00Z");
  try {
    await prisma.tenant.createMany({ data: [tenantId, other].map(id => ({ id, name: "Clínica de teste" })) });
    await prisma.clinicorpIntegration.create({ data: {
      tenantId, apiUser: "simulado", apiToken: "simulado", subscriberId: "teste", patientsFullAt: now, historyBirthMonth: 11,
    } });
    await prisma.monthlyRoiReport.create({ data: {
      tenantId, month: "2026-11", assumptions: { ...EMPTY_ASSUMPTIONS, completedStatusTypes: ["PRESENT"] },
    } });
    const lead = await prisma.lead.create({ data: {
      tenantId, phone: "5511988887777", name: "Nome editado", nameEditedAt: now, originChannel: "whatsapp_qr",
    } });
    const unrelated = await prisma.lead.create({ data: { tenantId: other, phone: "5511977776666" } });
    await prisma.patient.createMany({ data: ["10", "20"].map(externalId => ({
      tenantId: other, leadId: unrelated.id, name: "Outra conta", externalProvider: "clinicorp", externalId,
    })) });
    api.listClinicorpRegistered.mockResolvedValue({ ok: true, data: [
      { PatientId: 10, Name: "Exemplo", MobilePhone: "11988887777" },
      { PatientId: 11, Name: "Dependente", MobilePhone: "11988887777" },
    ] });
    await importHistoryStep(tenantId, now);
    expect((await clinicorpImportStatus(tenantId))?.total).toBe(2);
    expect((await clinicorpImportStatus(tenantId, now))?.since).toBeNull();
    await prisma.clinicorpIntegration.update({ where: { tenantId }, data: { historyBirthMonth: 11 } });
    api.listClinicorpRegistered.mockResolvedValue({ ok: true, data: [
      { PatientId: 10, Name: "Conflito", MobilePhone: "11933332222" },
    ] });
    await importHistoryStep(tenantId, now);
    expect(await prisma.patient.findFirst({ where: { tenantId, externalId: "10" } }))
      .toMatchObject({ leadId: lead.id, name: "Exemplo" });
    const startsAt = new Date("2026-12-01T12:00:00Z");
    const visit = { startsAt, patientName: "Exemplo", phone: null, statusType: "PRESENT", canceled: false };
    api.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      { ...visit, id: "1", patientId: "10" },
      { ...visit, id: "2", patientId: "20" },
      { ...visit, id: "3", patientId: "11", patientName: "Dependente", statusType: "MISSED" },
      { ...visit, id: "4", patientId: "30", phone: "11955554444" },
      { ...visit, id: "5", patientId: "30", phone: "11955553333" },
    ] });
    api.listClinicorpEstimates.mockResolvedValue({ ok: true, data: [
      { id: 7, PatientId: 10, PatientName: "Exemplo", Amount: 120.55, Date: startsAt.toISOString(), Status: "APPROVED" },
    ] });
    for (let i = 0; i < 2; i++) {
      await prisma.clinicorpIntegration.update({ where: { tenantId }, data: { historyBefore: "2026-12-16" } });
      expect(await importHistoryStep(tenantId, now)).toMatchObject({ ok: true });
    }
    expect(await clinicorpImportStatus(tenantId)).toMatchObject({ visits: 2, estimates: 1, total: 2 });
    expect(await prisma.clinicorpRecord.findMany({ where: { tenantId, leadId: lead.id }, orderBy: { externalId: "asc" } }))
      .toMatchObject([{ externalId: "1", status: "realizada" }, { externalId: "3", status: "faltou" },
        { externalId: "7", valueCents: 12055, status: "aprovado" }]);
    expect(await prisma.lead.findMany({ where: { tenantId } })).toMatchObject([
      { name: "Nome editado", originChannel: "whatsapp_qr", lastVisitAt: startsAt },
    ]);
    expect(await prisma.clinicorpRecord.count({ where: { tenantId: other } })).toBe(0);
    expect(await prisma.conversation.count({ where: { tenantId } })).toBe(0);
    api.listClinicorpAgenda.mockResolvedValue({ status: "ok", skipped: 0, items: [
      { ...visit, id: "1", patientId: "10", statusType: "CONFIRMED" },
    ] });
    api.listClinicorpEstimates.mockResolvedValue({ ok: true, data: [] });
    await prisma.clinicorpIntegration.update({ where: { tenantId }, data: { historyBefore: "2026-12-16" } });
    await importHistoryStep(tenantId, now);
    expect(await prisma.lead.findFirst({ where: { tenantId, id: lead.id } }))
      .toMatchObject({ lastVisitAt: null, patientAt: startsAt });
    expect(await prisma.clinicorpRecord.findFirst({ where: { tenantId, externalId: "1" } }))
      .toMatchObject({ status: "não verificada" });

    // Cadastro sem movimentação e conclusão da fila de detalhes.
    await prisma.clinicorpIntegration.update({ where: { tenantId }, data: { historyBirthMonth: 11 } });
    api.listClinicorpRegistered.mockResolvedValue({ ok: true, data: [
      { PatientId: 51, Name: "Novo cadastro", MobilePhone: "11944445555", BirthDate: "1994-12-15" },
    ] });
    await importHistoryStep(tenantId, now);
    expect(await prisma.lead.findFirst({ where: { tenantId, name: "Novo cadastro" } }))
      .toMatchObject({ patientAt: null, importedAt: now, birthDate: "1994-12-15" });
    await prisma.clinicorpIntegration.update({ where: { tenantId }, data: { historyDoneAt: now } });
    expect(await clinicorpImportStatus(tenantId, now)).toMatchObject({ total: 3, complete: false });
    api.getClinicorpPatient.mockResolvedValue({ ok: true, data: null });
    expect(await importHistoryStep(tenantId, now)).toMatchObject({ ok: true, done: true, calls: 3 });
    expect(await clinicorpImportStatus(tenantId, now)).toMatchObject({ total: 3, complete: true });
    expect(await prisma.conversation.count({ where: { tenantId } })).toBe(0);
  } finally {
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, other] } } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  }
}, 15000);
