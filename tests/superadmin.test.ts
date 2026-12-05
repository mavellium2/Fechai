import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: { user: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() } },
  links: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.db }));
vi.mock("@/modules/auth/session-state", () => ({ revokeSessions: vi.fn() }));
vi.mock("@/modules/team/links", () => ({ memberLinks: mocks.links }));

import { planPromotion, revokeSuperadmin } from "@/modules/admin/superadmin";

type Member = { id: string; role: string; teamRole: string; active: boolean };
const member = (id: string, teamRole = "AGENT", role = "OWNER"): Member => ({ id, role, teamRole, active: true });
const found = (me: Member, others: Member[], tenantId = "cliente") =>
  mocks.db.user.findUnique.mockResolvedValue({ ...me, tenantId, tenant: { name: "Clínica", users: [me, ...others] } });

describe("tornar SuperAdmin", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.links.mockResolvedValue([]); });

  it("move quem está numa conta de cliente com outras pessoas", async () => {
    found(member("a"), [member("b", "OWNER")]);
    expect(await planPromotion("a", "mavellium")).toMatchObject({ ok: true, move: true, turnsInternal: false });
  });

  it("não deixa o cliente sem Dono nem leva quem tem histórico", async () => {
    found(member("a", "OWNER"), [member("b")]);
    expect(await planPromotion("a", "mavellium")).toMatchObject({ ok: false });
    found(member("a"), [member("b", "OWNER")]);
    mocks.links.mockResolvedValue([{ label: "Mensagens enviadas", count: 2 }]);
    expect(await planPromotion("a", "mavellium")).toMatchObject({ ok: false });
  });

  it("promove no lugar em conta interna e avisa quando é a única pessoa", async () => {
    found(member("a"), [member("s", "OWNER", "SUPERADMIN")]);
    expect(await planPromotion("a", "mavellium")).toMatchObject({ ok: true, move: false, turnsInternal: false });
    found(member("a", "OWNER"), []);
    expect(await planPromotion("a", "mavellium")).toMatchObject({ ok: true, move: false, turnsInternal: true });
  });

  it("ninguém tira o próprio acesso", async () => {
    expect(await revokeSuperadmin("eu", "eu")).toMatchObject({ ok: false });
    expect(mocks.db.user.update).not.toHaveBeenCalled();
  });
});
