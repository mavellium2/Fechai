import { beforeEach, describe, expect, it, vi } from "vitest";

/** Adicionar usuário direto na tela Equipe, com senha temporária. */

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), create: vi.fn() },
  invitation: { findFirst: vi.fn() },
  unit: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { createMember } from "@/modules/team/create";

const input = { tenantId: "t-1", email: " Ana@Clinica.com ", name: " Ana ", teamRole: "AGENT" as const, passwordHash: "hash" };

describe("adicionar usuário", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.user.findUnique.mockResolvedValue(null);
    db.invitation.findFirst.mockResolvedValue(null);
    db.unit.findMany.mockResolvedValue([]);
    db.user.create.mockResolvedValue({ id: "u-9" });
  });

  it("cria o login na conta, com o papel e a troca de senha obrigatória", async () => {
    await expect(createMember(input)).resolves.toEqual({ ok: true, userId: "u-9", email: "ana@clinica.com" });
    expect(db.user.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "t-1", email: "ana@clinica.com", name: "Ana", teamRole: "AGENT", mustChangePassword: true,
    });
  });

  it("só liga unidades que são desta conta", async () => {
    db.unit.findMany.mockResolvedValue([{ id: "un-1" }]);
    await createMember({ ...input, unitIds: ["un-1", "de-outra-conta"] });
    expect(db.unit.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: "t-1" });
    expect(db.user.create.mock.calls[0][0].data.units).toEqual({ create: [{ tenantId: "t-1", unitId: "un-1" }] });
  });

  it("recusa e-mail que já tem login", async () => {
    db.user.findUnique.mockResolvedValue({ id: "outro" });
    await expect(createMember(input)).resolves.toEqual({ ok: false, problem: "email_taken" });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("recusa e-mail com convite em aberto", async () => {
    db.invitation.findFirst.mockResolvedValue({ id: "c-1" });
    await expect(createMember(input)).resolves.toEqual({ ok: false, problem: "already_invited" });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("trata a corrida pelo mesmo e-mail", async () => {
    db.user.create.mockRejectedValue({ code: "P2002" });
    await expect(createMember(input)).resolves.toEqual({ ok: false, problem: "email_taken" });
  });
});
