import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  updateMany: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { calendarIntegration: mocks } }));
vi.mock("@/modules/scheduling/features", () => ({ getCalendarFeatures: async () => ({ googleEnabled: true }) }));

import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { connectGoogleCalendar, deleteEventFromGoogle, getCalendarIntegration, pushEventToGoogle } from "@/modules/scheduling/google";

const appointment = {
  title: "Avaliação",
  startsAt: new Date("2026-12-07T14:00:00Z"),
  endsAt: new Date("2026-12-07T14:30:00Z"),
  timeZone: "America/Sao_Paulo",
};

const integration = {
  id: "integracao",
  tenantId: "clinica",
  calendarId: "primary",
  syncEnabled: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ENCRYPTION_KEY", "chave-de-teste-exclusiva-desta-suite-credenciais");
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Credenciais do Google Agenda", () => {
  it("a eliminação exige a agenda original e aceita o evento já removido", async () => {
    const expected = { ...integration, accountEmail: "agenda@example.test" };
    mocks.findUnique.mockResolvedValue({
      ...expected, accessToken: encryptSecret("acesso-teste"), expiresAt: new Date(Date.now() + 3_600_000),
    });
    expect(await deleteEventFromGoogle("clinica", "evento", { ...expected, accountEmail: "outra@example.test" })).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 410 }));
    expect(await deleteEventFromGoogle("clinica", "evento", expected)).toBe(true);
    expect(mocks.fetch).toHaveBeenCalledWith(expect.stringContaining("/calendars/primary/events/evento"), expect.objectContaining({ method: "DELETE" }));
  });
  it("cifra os dois tokens na conexão e limita os campos da tela", async () => {
    mocks.fetch
      .mockResolvedValueOnce(Response.json({ access_token: "acesso", refresh_token: "renovacao", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ email: "agenda@example.test" }));

    await connectGoogleCalendar(integration.tenantId, "codigo");
    const { create, update } = mocks.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ tenantId: integration.tenantId, accountEmail: "agenda@example.test" });
    expect(decryptSecret(create.accessToken)).toBe("acesso");
    expect(decryptSecret(create.refreshToken)).toBe("renovacao");
    expect(update.accessToken).not.toBe("acesso");
    expect(update.refreshToken).not.toBe("renovacao");
    expect(decryptSecret(update.accessToken)).toBe("acesso");
    expect(decryptSecret(update.refreshToken)).toBe("renovacao");

    await getCalendarIntegration(integration.tenantId);
    expect(mocks.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { tenantId: integration.tenantId },
      select: { accountEmail: true, syncEnabled: true },
    });
  });

  it.each([false, true])("lê o token válido com cifra=%s e não registra o corpo do erro", async (encrypted) => {
    mocks.findUnique.mockResolvedValue({
      ...integration,
      accessToken: encrypted ? encryptSecret("token-valido") : "token-valido",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    mocks.fetch.mockResolvedValueOnce(new Response("dado-pessoal-de-teste", { status: 400 }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await pushEventToGoogle(integration.tenantId, appointment)).toBeNull();
    expect(mocks.fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer token-valido" }),
    }));
    expect(log.mock.calls).toEqual([["[google-calendar] criar evento falhou", { httpStatus: 400 }]]);
  });

  it("cifra a renovação legada e usa somente o novo token em texto claro na chamada externa", async () => {
    mocks.findUnique.mockResolvedValue({
      ...integration, accessToken: "antigo", refreshToken: "renovacao-legada", expiresAt: new Date(0),
    });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.fetch
      .mockResolvedValueOnce(Response.json({ access_token: "novo", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ id: "evento" }));

    expect(await pushEventToGoogle(integration.tenantId, appointment)).toBe("evento");
    const { where, data } = mocks.updateMany.mock.calls[0][0];
    expect(where).toMatchObject({ id: integration.id, tenantId: integration.tenantId, refreshToken: "renovacao-legada" });
    expect(decryptSecret(data.accessToken)).toBe("novo");
    expect(decryptSecret(data.refreshToken)).toBe("renovacao-legada");
    expect(mocks.fetch.mock.calls[0][1].body.get("refresh_token")).toBe("renovacao-legada");
    expect(mocks.fetch.mock.calls[1][1].headers.Authorization).toBe("Bearer novo");
  });

  it("não tenta enviar um envelope que não decifra", async () => {
    mocks.findUnique.mockResolvedValue({
      ...integration, accessToken: "v1:invalido", refreshToken: null, expiresAt: new Date(Date.now() + 3_600_000),
    });

    expect(await pushEventToGoogle(integration.tenantId, appointment)).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
