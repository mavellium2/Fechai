import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(), categories: vi.fn(), create: vi.fn(), features: vi.fn(), status: vi.fn(),
  lead: vi.fn(), conflict: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({
  requireTenant: vi.fn(async () => ({
    tenantId: "tenant-logado",
    member: { tenantId: "tenant-logado", userId: "usuario-logado", teamRole: "OWNER", actorUserId: "usuario-logado", impersonating: false },
  })),
}));
vi.mock("@/lib/prisma", async () => ({ prisma: {
  ...(await import("./helpers/units-mock")).primaryUnitPrisma(),
  clinicorpIntegration: { updateMany: mocks.updateMany },
  agent: { findFirst: vi.fn(async () => null) }, lead: { findFirst: mocks.lead },
} }));
vi.mock("@/lib/rate-limit", () => ({ payloadTooLarge: vi.fn(() => null) }));
vi.mock("@/modules/whatsapp", () => ({}));
vi.mock("@/lib/widget/deploy", () => ({}));
vi.mock("@/lib/bunny", () => ({}));
vi.mock("@/modules/audit/log", () => ({}));
vi.mock("@/modules/scheduling/google", () => ({}));
vi.mock("@/modules/scheduling/features", () => ({ getCalendarFeatures: mocks.features }));
vi.mock("@/modules/scheduling/clinicorp", () => ({ listClinicorpCategories: mocks.categories, getClinicorpStatus: mocks.status }));
vi.mock("@/modules/scheduling/repository", () => ({
  agendaUnitOfContact: async () => undefined,
  createAppointment: mocks.create,
  hasConflictAnywhere: mocks.conflict,
}));

import { rereadClinicorpHistoryAction, saveClinicorpSettingsAction } from "@/app/(dashboard)/integracoes/calendar-actions";
import { createManualAppointment } from "@/app/(dashboard)/agenda/actions";
import { AvailabilityUnavailableError } from "@/modules/scheduling/availability-error";
import { loadClinicorpDurationNamesAction, loadClinicorpReminderTypesAction } from "@/app/(dashboard)/agentes/schedule-actions";

it("agenda a releitura apenas após a conclusão e preserva a pausa do worker", async () => {
  mocks.features.mockResolvedValueOnce({ clinicorpEnabled: false });
  expect((await rereadClinicorpHistoryAction()).ok).toBe(false);
  expect(mocks.updateMany).not.toHaveBeenCalled();
  mocks.features.mockResolvedValue({ clinicorpEnabled: true });
  mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
  expect((await rereadClinicorpHistoryAction()).ok).toBe(true);
  expect(mocks.updateMany).toHaveBeenCalledWith({
    where: expect.objectContaining({ tenantId: "tenant-logado", historyDoneAt: { not: null } }),
    data: { historyBirthMonth: 0, historyBefore: null, historyEmptyWindows: 0, historyDoneAt: null },
  });
  expect((await rereadClinicorpHistoryAction()).ok).toBe(false);
});

function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}
const preferences = { businessId: "111111111111", dentistId: "222222222222", categoryDescription: "Avaliação" };
const appointment = { title: "Teste", date: "2026-09-14", time: "16:30", durationMinutes: "15", leadId: "contato-1" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.conflict.mockResolvedValue(false);
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.categories.mockResolvedValue({ ok: true, data: [{ id: "333333333333", name: "Avaliação" }] });
  mocks.features.mockResolvedValue({ clinicorpEnabled: true });
  mocks.status.mockResolvedValue({ syncEnabled: true });
  mocks.lead.mockResolvedValue({ id: "contato-1", phone: "5511999990000" });
  mocks.create.mockResolvedValue({ clinicorpSync: { status: "synced", appointmentId: "123" } });
});

it("mostra falha de disponibilidade no agendamento manual sem gravar", async () => {
  mocks.conflict.mockRejectedValue(new AvailabilityUnavailableError());
  expect(await createManualAppointment(null, form(appointment))).toEqual({ ok: false, error: expect.stringContaining("conferir a disponibilidade") });
  expect(mocks.create).not.toHaveBeenCalled();
});

it("não anuncia sucesso no formulário manual quando o Clinicorp recusa por conflito", async () => {
  mocks.create.mockResolvedValue({ clinicorpSync: { status: "failed", reason: "conflict", error: "Horário ocupado" } });
  expect(await createManualAppointment(null, form(appointment))).toEqual({ ok: false, error: expect.stringContaining("Escolha outro horário") });
});

describe("salvar preferências do Clinicorp", () => {
  it("grava profissional e categoria na conta autenticada e confirma o salvamento", async () => {
    const data = form({ ...preferences, tenantId: "outra-conta" });
    expect(await saveClinicorpSettingsAction(null, data)).toEqual({ ok: true, info: "Preferências salvas." });
    expect(mocks.updateMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-logado" }, data: preferences });
  });

  it.each(["businessId", "dentistId", "categoryDescription"])("não apaga valores salvos quando o formulário omite %s", async (key) => {
    const data = form(preferences);
    data.delete(key);
    expect(await saveClinicorpSettingsAction(null, data)).toMatchObject({ ok: false });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("erro na consulta de categorias preserva as preferências anteriores", async () => {
    mocks.categories.mockResolvedValue({ ok: false, error: "API indisponível" });
    expect(await saveClinicorpSettingsAction(null, form(preferences))).toMatchObject({ ok: false, error: "API indisponível" });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});

describe("agendamento manual com Clinicorp", () => {
  it("exige contato antes de criar quando o envio está ativado", async () => {
    expect(await createManualAppointment(null, form({ ...appointment, leadId: "" }))).toMatchObject({ ok: false });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("permite compromisso sem contato quando o espelho está desligado", async () => {
    mocks.features.mockResolvedValue({ clinicorpEnabled: false });
    expect(await createManualAppointment(null, form({ ...appointment, leadId: "" }))).toMatchObject({ ok: true });
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it("valida o contato na conta autenticada", async () => {
    mocks.lead.mockResolvedValue(null);
    expect(await createManualAppointment(null, form(appointment))).toMatchObject({ ok: false });
    expect(mocks.lead).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "contato-1", tenantId: "tenant-logado", isTest: false } }));
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("informa que salvou localmente e avisa que o espelho falhou, sem sugerir outro agendamento", async () => {
    mocks.create.mockResolvedValue({ clinicorpSync: { status: "failed", error: "API indisponível" } });
    const result = await createManualAppointment(null, form(appointment));
    expect(result).toMatchObject({ ok: true, info: "Compromisso salvo no fechai.", warning: expect.stringContaining("Não crie outro compromisso") });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ startsAt: new Date("2026-09-14T19:30:00Z"), durationMinutes: 15 }));
  });
});

describe("trazer tipos de atendimento do Clinicorp", () => {
  it("traz todas as categorias para lembretes, inclusive após a 12ª, usando a conta autenticada", async () => {
    const rows = Array.from({ length: 15 }, (_, index) => ({ id: String(index + 1), name: index === 14 ? "Avaliação" : `Tipo ${index + 1}` }));
    mocks.categories.mockResolvedValue({ ok: true, data: rows });
    expect(await loadClinicorpReminderTypesAction()).toEqual({ ok: true, names: rows.map((row) => row.name) });
    expect(mocks.categories).toHaveBeenCalledWith("tenant-logado");
    const durations = await loadClinicorpDurationNamesAction();
    expect(durations).toMatchObject({ ok: true });
    if (durations.ok) expect(durations.names).toHaveLength(12);
  });
  it("não carrega categorias para lembretes com integração desligada", async () => {
    mocks.features.mockResolvedValue({ clinicorpEnabled: false });
    expect(await loadClinicorpReminderTypesAction()).toMatchObject({ ok: false });
    expect(mocks.categories).not.toHaveBeenCalled();
  });
  it("devolve os nomes das categorias — sem duração, que o Clinicorp não informa", async () => {
    mocks.categories.mockResolvedValue({ ok: true, data: [
      { id: "1", name: "Avaliação" },
      { id: "2", name: "Limpeza" },
    ] });
    const result = await loadClinicorpDurationNamesAction();
    // Só nomes: a resposta não tem como carregar minutos, e a tela preenche em branco.
    expect(result).toEqual({ ok: true, names: ["Avaliação", "Limpeza"] });
  });

  it("descarta nome repetido, que o agente não teria como escolher", async () => {
    mocks.categories.mockResolvedValue({ ok: true, data: [
      { id: "1", name: "Limpeza" },
      { id: "2", name: "LIMPEZA" },
      { id: "3", name: "limpeza " },
    ] });
    expect(await loadClinicorpDurationNamesAction()).toEqual({ ok: true, names: ["Limpeza"] });
  });

  it("recusa quando o Clinicorp está desabilitado, mesmo com credencial salva", async () => {
    mocks.features.mockResolvedValue({ clinicorpEnabled: false });
    const result = await loadClinicorpDurationNamesAction();
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("desabilitado") });
    // Não gasta chamada de rede numa integração que a conta desligou.
    expect(mocks.categories).not.toHaveBeenCalled();
  });

  it("repassa o motivo do Clinicorp em vez de um erro genérico", async () => {
    mocks.categories.mockResolvedValue({ ok: false, error: "Credenciais recusadas (401)." });
    expect(await loadClinicorpDurationNamesAction()).toEqual({ ok: false, error: "Credenciais recusadas (401)." });
  });

  it("explica a lista vazia em vez de devolver sucesso sem nada", async () => {
    mocks.categories.mockResolvedValue({ ok: true, data: [] });
    expect(await loadClinicorpDurationNamesAction()).toMatchObject({ ok: false, error: expect.stringContaining("Nenhuma categoria") });
  });
});
