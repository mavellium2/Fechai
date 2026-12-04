import { beforeEach, describe, expect, it, vi } from "vitest";
import { extrasFor, GRANTABLE_PERMISSIONS, hasPermission, sessionCan, whereCan } from "@/lib/permissions";
import { setMemberPermissions } from "@/modules/team/manage";

describe("permissões extras por pessoa", () => {
  it("somam ao papel", () => {
    expect(hasPermission("AGENT", "relatorios:ver")).toBe(false);
    expect(hasPermission({ teamRole: "AGENT", extraPermissions: ["relatorios:ver"] }, "relatorios:ver")).toBe(true);
    expect(sessionCan({ teamRole: "VIEWER", extraPermissions: ["campanhas:gerenciar"] }, "campanhas:gerenciar")).toBe(true);
  });

  it("nunca liberam equipe nem conta, mesmo gravadas no banco", () => {
    const forged = { teamRole: "AGENT", extraPermissions: ["usuarios:gerenciar", "conta:gerenciar"] };
    expect(hasPermission(forged, "usuarios:gerenciar")).toBe(false);
    expect(hasPermission(forged, "conta:gerenciar")).toBe(false);
    expect(GRANTABLE_PERMISSIONS).not.toContain("usuarios:gerenciar");
  });

  it("não ressuscitam papel inválido", () => {
    expect(hasPermission({ teamRole: "NONE", extraPermissions: ["conversas:ver"] }, "conversas:ver")).toBe(false);
  });

  it("guardam as dependências e não repetem o que o papel já dá", () => {
    expect(extrasFor("AGENT", ["relatorios:editar", "conversas:ver", "qualquer"])).toEqual(["relatorios:ver", "relatorios:editar"]);
  });

  it("entram no filtro de quem pode atender", () => {
    expect(whereCan("conversas:atender")).toMatchObject({ OR: [expect.anything(), { extraPermissions: { has: "conversas:atender" } }] });
  });
});

const db = vi.hoisted(() => ({ findFirst: vi.fn(), updateMany: vi.fn() }));
const revoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: { user: db } }));
vi.mock("@/modules/auth/session-state", () => ({ revokeSessions: revoke }));
vi.mock("@/modules/crm/assignments", () => ({ releaseConversationsOf: vi.fn() }));

describe("liberar permissões: travas", () => {
  const person = { id: "u-2", name: "Ana", email: "ana@x.test", teamRole: "AGENT", extraPermissions: [], active: true };
  const input = { tenantId: "t-1", userId: "u-2", permissions: ["relatorios:ver"] };
  const admin = { userId: "u-1", teamRole: "ADMIN" };

  beforeEach(() => {
    vi.clearAllMocks();
    db.findFirst.mockResolvedValue(person);
  });

  it("ninguém muda as próprias", async () => {
    await expect(setMemberPermissions({ ...input, actor: { userId: "u-2", teamRole: "ADMIN" } })).resolves.toEqual({ ok: false, problem: "self" });
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("Admin não mexe em Dono", async () => {
    db.findFirst.mockResolvedValue({ ...person, teamRole: "OWNER" });
    await expect(setMemberPermissions({ ...input, actor: admin })).resolves.toEqual({ ok: false, problem: "admin_vs_owner" });
  });

  it("ninguém dá o que não tem", async () => {
    await expect(setMemberPermissions({ ...input, actor: { userId: "u-1", teamRole: "AGENT" } })).resolves.toEqual({ ok: false, problem: "beyond_actor" });
  });

  it("grava só o concedível, com a conta no filtro, e derruba as sessões", async () => {
    const result = await setMemberPermissions({ ...input, actor: admin, permissions: ["relatorios:ver", "conta:gerenciar"] });
    expect(result).toMatchObject({ ok: true, after: ["relatorios:ver"] });
    expect(db.updateMany).toHaveBeenCalledWith({ where: { id: "u-2", tenantId: "t-1" }, data: { extraPermissions: ["relatorios:ver"] } });
    expect(revoke).toHaveBeenCalledWith("t-1", "u-2");
  });
});
