import { afterEach, describe, expect, it, vi } from "vitest";

/** Com `CLINICORP_READONLY=1`, nenhuma chamada que muda dados sai para o Clinicorp. */
vi.mock("@/lib/prisma", () => ({
  prisma: {
    clinicorpIntegration: {
      findUnique: async () => ({ tenantId: "t1", apiUser: "u", apiToken: "t", subscriberId: "s", businessId: "1", syncEnabled: true }),
      update: async () => ({}),
      updateMany: async () => ({ count: 1 }),
    },
  },
}));
vi.mock("@/lib/crypto", () => ({ decryptSecret: (v: string) => v, encryptSecret: (v: string) => v }));
vi.mock("@/modules/scheduling/features", () => ({ getCalendarFeatures: async () => ({ clinicorpEnabled: true }) }));

import { cancelAppointmentInClinicorp, readClinicorpClinic } from "@/modules/scheduling/clinicorp";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Clinicorp somente leitura", () => {
  it("a importação do cadastro só faz GET", async () => {
    vi.stubEnv("CLINICORP_READONLY", "1");
    const fetched = vi.fn(async () => new Response("[]"));
    vi.stubGlobal("fetch", fetched);
    await readClinicorpClinic("t1");
    const methods = (fetched.mock.calls as unknown as [URL, RequestInit][]).map(([, init]) => init.method);
    // 4 do cadastro e a reserva de especialidades, porque os procedimentos vieram vazios.
    expect(methods).toEqual(Array(5).fill("GET"));
  });

  it("cancelar não sai daqui, nem pelo caminho que ignora o envio desligado", async () => {
    vi.stubEnv("CLINICORP_READONLY", "1");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetched = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    expect(await cancelAppointmentInClinicorp("t1", "123")).toBe(false);
    expect(fetched).not.toHaveBeenCalled();
  });
});
