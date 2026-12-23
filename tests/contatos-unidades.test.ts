import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  lead: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
  conversation: { findMany: vi.fn(), create: vi.fn() },
  whatsappInstance: { findMany: vi.fn() },
  whatsappBlockedNumber: { findUnique: vi.fn(async () => null) },
  tenant: { findUnique: vi.fn() },
  clinicorpIntegration: { findUnique: vi.fn() },
  clinicorpRecord: { findMany: vi.fn() },
}));
const member = vi.hoisted(() => ({ userId: "user-1", teamRole: "AGENT", actorUserId: "user-1", impersonating: false }));
const memberUnitScope = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/session", () => ({
  requirePermission: async () => ({ tenantId: "tenant-1", session: { user: { id: member.userId } }, member }),
  requirePagePermission: async () => ({ tenantId: "tenant-1", member }),
}));
vi.mock("@/lib/rate-limit", () => ({ payloadTooLarge: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/modules/crm/conversation-lock", () => ({
  withConversationContactLock: (_tenantId: string, _phone: string, callback: (client: typeof db) => unknown) => callback(db),
}));
vi.mock("@/modules/audit/log", () => ({ recordAudit: vi.fn() }));
vi.mock("@/modules/units/units", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/units/units")>()),
  memberUnitScope,
}));

import { addContact, sendMessageToContact } from "@/app/(dashboard)/contatos/actions";
import ContatosPage from "@/app/(dashboard)/contatos/page";

function contactForm() {
  const form = new FormData();
  form.set("phone", "(11) 99876-5432");
  form.set("firstName", "Contato de teste");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  memberUnitScope.mockResolvedValue({ ids: ["principal"], primaryId: "principal" });
  db.lead.findMany.mockResolvedValue([]);
  db.clinicorpRecord.findMany.mockResolvedValue([]);
  db.conversation.findMany.mockResolvedValue([]);
  db.whatsappInstance.findMany.mockResolvedValue([]);
});

describe("Contatos por unidade", () => {
  it("aplica busca dentro do recorte", async () => {
    await ContatosPage({ searchParams: Promise.resolve({ q: "teste" }) });

    const conversationScope = {
      OR: [
        { whatsappInstance: { unitId: { in: ["principal"] } } },
        { instagramConnection: { unitId: { in: ["principal"] } } },
        { whatsappInstanceId: null, instagramConnectionId: null },
        { whatsappInstance: { unitId: null } },
        { instagramConnection: { unitId: null } },
      ],
    };
    expect(db.lead.findMany.mock.calls[0][0].where).toEqual({
      tenantId: "tenant-1", isTest: false,
      OR: [{ conversation: { is: null } }, { conversation: { is: conversationScope } }],
      AND: { OR: [{ name: { contains: "teste", mode: "insensitive" } }, { phone: { contains: "teste" } }] },
    });
    expect(db.conversation.findMany).not.toHaveBeenCalled();
  });

  it("o cadastro checa a unidade do contato resolvido pelo alias antes de completar o nome", async () => {
    db.lead.findFirst.mockResolvedValue(null);
    db.lead.findMany.mockResolvedValue([{ id: "lead-existente", name: null, isTest: false }]);

    await expect(addContact(null, contactForm())).resolves.toMatchObject({ ok: false });

    expect(db.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-1", phone: { in: ["551198765432"] } },
    }));
    expect(db.lead.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant-1", id: "lead-existente", OR: expect.any(Array) }),
    }));
    expect(db.lead.update).not.toHaveBeenCalled();
    expect(db.lead.create).not.toHaveBeenCalled();
    expect(db.conversation.create).not.toHaveBeenCalled();
  });

  it("reserva novos cadastros à principal e aplica o vínculo da filial ao consultar um envio", async () => {
    memberUnitScope.mockResolvedValue({ ids: ["filial"], primaryId: "principal" });
    await expect(addContact(null, contactForm())).resolves.toMatchObject({ ok: false });
    expect(db.lead.findFirst).not.toHaveBeenCalled();
    expect(db.lead.create).not.toHaveBeenCalled();

    db.lead.findFirst.mockResolvedValue(null);
    await expect(sendMessageToContact("lead-1", "Olá!")).resolves.toEqual({ ok: false, error: "Contato não encontrado." });
    expect(db.lead.findFirst.mock.calls[0][0].where).toEqual({
      tenantId: "tenant-1", id: "lead-1",
      conversation: { is: { OR: [{ whatsappInstance: { unitId: { in: ["filial"] } } }, { instagramConnection: { unitId: { in: ["filial"] } } }] } },
    });
    expect(db.whatsappInstance.findMany).not.toHaveBeenCalled();
    expect(db.conversation.create).not.toHaveBeenCalled();
  });
});
