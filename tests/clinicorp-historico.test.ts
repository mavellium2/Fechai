import { beforeEach, describe, expect, it, vi } from "vitest";

/** Histórico antigo do Clinicorp em passos: dados fictícios. */
const mocks = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  agenda: vi.fn(), estimates: vi.fn(), registered: vi.fn(), save: vi.fn(), patients: vi.fn(), pending: vi.fn(), complete: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { patient: { findMany: mocks.pending }, clinicorpIntegration: {
  findUnique: async () => mocks.state,
  updateMany: async ({ data }: { data: Record<string, unknown> }) => Object.assign(mocks.state, data),
} } }));
vi.mock("@/modules/scheduling/clinicorp", () => ({
  listClinicorpAgenda: mocks.agenda, listClinicorpEstimates: mocks.estimates, listClinicorpRegistered: mocks.registered,
}));
vi.mock("@/modules/scheduling/clinicorp-patients", () => ({ savePeople: mocks.save, savePatients: mocks.patients, completePatient: mocks.complete }));

import { EMPTY_WINDOWS_TO_STOP, importHistoryStep } from "@/modules/scheduling/clinicorp-history";
import { cooldownMs, failurePauseMs } from "@/modules/scheduling/clinicorp-pace";

const now = new Date("2026-12-11T12:00:00Z");

beforeEach(() => {
  mocks.state = { patientsFullAt: new Date("2026-12-11T00:00:00Z"), historyBirthMonth: 12, historyBefore: null, historyEmptyWindows: 0, historyDoneAt: null };
  mocks.agenda.mockResolvedValue({ status: "ok", items: [] });
  mocks.estimates.mockResolvedValue({ ok: true, data: [] });
  mocks.save.mockResolvedValue({ created: 0, updated: 0, changes: [] });
});

describe("importHistoryStep", () => {
  it("começa onde a leitura de um ano parou e anda 30 dias para trás", async () => {
    await importHistoryStep("t1", now);
    expect(mocks.agenda).toHaveBeenLastCalledWith("t1", "2025-11-11", "2025-12-10", expect.any(String), { fresh: true });
    await importHistoryStep("t1", now);
    expect(mocks.agenda).toHaveBeenLastCalledWith("t1", "2025-10-12", "2025-11-10", expect.any(String), { fresh: true });
  });

  it("para depois de um ano seguido sem nada", async () => {
    mocks.state.historyEmptyWindows = EMPTY_WINDOWS_TO_STOP - 1;
    await importHistoryStep("t1", now);
    expect(mocks.state.historyDoneAt).toEqual(now);
  });

  it("falha na leitura não avança o cursor", async () => {
    mocks.estimates.mockResolvedValue({ ok: false, error: "fora do ar" });
    expect(await importHistoryStep("t1", now)).toEqual({ ok: false, error: "fora do ar" });
    expect(mocks.state.historyBefore).toBeNull();
  });

  it("não reclassifica presenças durante falha na leitura dos status", async () => {
    mocks.agenda.mockResolvedValue({ status: "ok", items: [{ statusUnchecked: true }] });
    expect(await importHistoryStep("t1", now)).toMatchObject({ ok: false });
    expect(mocks.state.historyBefore).toBeNull();
  });
});

describe("depois do histórico", () => {
  it("completa os cadastros em lotes pequenos e para na primeira recusa", async () => {
    mocks.state.historyDoneAt = now;
    mocks.pending.mockResolvedValue([{ id: "p1", externalId: "1" }, { id: "p2", externalId: "2" }]);
    mocks.complete.mockResolvedValue({ ok: true });
    expect(await importHistoryStep("t1", now)).toMatchObject({ done: true, calls: 2 });
    mocks.complete.mockResolvedValue({ ok: false, error: "O Clinicorp respondeu com erro 429." });
    expect(await importHistoryStep("t1", now)).toMatchObject({ ok: false });
  });
});

describe("ritmo da importação", () => {
  it("fica em 120 chamadas por hora e espera horas quando o limite estoura", () => {
    expect(cooldownMs(120)).toBe(3_600_000);
    expect(failurePauseMs('erro 429: "API rate limit exceeded"')).toBe(6 * 3_600_000);
    expect(failurePauseMs("fora do ar")).toBe(3_600_000);
  });
});
