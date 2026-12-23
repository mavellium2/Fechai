import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ access: vi.fn(), conversations: vi.fn(), owner: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.owner } } }));
vi.mock("@/modules/admin/support-access", () => ({ currentSupportAccess: mocks.access }));
vi.mock("@/modules/admin/support-conversation-access", () => ({ getSupportConversationAccess: mocks.conversations }));

import { sessionCan } from "@/lib/permissions";
import { supportPanel } from "@/modules/admin/support-panel";

const can = async (permission: Parameters<typeof sessionCan>[1]) => {
  const panel = await supportPanel("admin-1");
  return sessionCan({ teamRole: "OWNER", deniedPermissions: panel!.deniedPermissions }, permission);
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ tenantId: "t-1", actorId: "admin-1", accessId: "a-1" });
  mocks.owner.mockResolvedValue({ id: "dono-1", email: "dono@clinica.test", tenant: { name: "Clínica" } });
  mocks.conversations.mockResolvedValue({ required: true, request: null });
});

describe("painel do cliente aberto pelo suporte", () => {
  it.each([[null, "request"], [{ status: "PENDING" }, "PENDING"], [{ status: "DENIED" }, "DENIED"], [{ status: "REVOKED" }, "REVOKED"]])(
    "fecha as áreas com conversas enquanto o Dono não aprova (%o)", async (request, status) => {
      mocks.conversations.mockResolvedValue({ required: true, request });
      expect((await supportPanel("admin-1"))?.conversations).toBe(status);
      for (const permission of ["conversas:ver", "conversas:atender", "crm:ver", "pacientes:lgpd"] as const) {
        expect(await can(permission), permission).toBe(false);
      }
      expect(await can("agentes:configurar")).toBe(true);
      expect(await can("integracoes:gerenciar")).toBe(true);
    });

  it.each([{ required: false, request: null }, { required: true, request: { status: "APPROVED" } }])(
    "abre as conversas quando a clínica permite, sem liberar plano e cobrança", async (conversations) => {
      mocks.conversations.mockResolvedValue(conversations);
      expect(await can("conversas:ver")).toBe(true);
      expect(await can("crm:operar")).toBe(true);
      expect(await can("conta:gerenciar")).toBe(false);
    });

  it("não abre sem acesso válido ou sem Dono ativo", async () => {
    mocks.owner.mockResolvedValueOnce(null);
    expect(await supportPanel("admin-1")).toBeNull();
    mocks.access.mockResolvedValue(null);
    expect(await supportPanel("admin-1")).toBeNull();
  });
});
