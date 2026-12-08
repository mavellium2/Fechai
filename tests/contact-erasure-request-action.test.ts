import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  requireProductAccess: vi.fn(),
  requestContactErasure: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/require-product", () => ({ requireProductAccess: mocks.requireProductAccess }));
vi.mock("@/lib/session", () => ({
  requirePermission: mocks.requirePermission,
  PermissionDeniedError: class PermissionDeniedError extends Error {},
}));
vi.mock("@/modules/contacts/privacy-erasure-request", () => ({ requestContactErasure: mocks.requestContactErasure }));

import { saveContactErasureRequest } from "@/app/(dashboard)/contatos/[id]/privacy-erasure-actions";
import { PermissionDeniedError } from "@/lib/session";

const member: Member = {
  tenantId: "clinica-teste", userId: "responsavel-teste", actorUserId: "responsavel-teste",
  teamRole: "ADMIN", impersonating: false,
};

function request() {
  const form = new FormData();
  form.set("reason", "TITULAR");
  form.set("confirmed", "on");
  return form;
}

describe("registro de solicitação de eliminação na ficha", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePermission.mockResolvedValue({ tenantId: member.tenantId, member });
    mocks.requestContactErasure.mockResolvedValue({ ok: true, protocol: "protocolo-teste" });
  });

  it("usa somente o ator e a conta da sessão e atualiza a ficha autorizada", async () => {
    const form = request();
    form.set("tenantId", "clinica-enviada-pelo-cliente");
    form.set("actorUserId", "autor-enviado-pelo-cliente");

    expect(await saveContactErasureRequest("contato-teste", null, form))
      .toMatchObject({ ok: true, protocol: "protocolo-teste" });
    expect(mocks.requirePermission).toHaveBeenCalledExactlyOnceWith("pacientes:lgpd");
    expect(mocks.requireProductAccess).toHaveBeenCalledOnce();
    expect(mocks.requestContactErasure).toHaveBeenCalledExactlyOnceWith(member.tenantId, member, "contato-teste", {
      reason: "TITULAR", confirmed: true,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/contatos/contato-teste");
  });

  it("recusa sem LGPD, leitura ou sessão própria", async () => {
    mocks.requirePermission.mockRejectedValueOnce(new PermissionDeniedError("pacientes:lgpd"));
    expect(await saveContactErasureRequest("contato-teste", null, request())).toMatchObject({ ok: false, code: "forbidden" });
    for (const candidate of [{ ...member, teamRole: "NONE" }, { ...member, impersonating: true }, {
      ...member, actorUserId: "outra-pessoa",
    }]) {
      mocks.requirePermission.mockResolvedValueOnce({ tenantId: member.tenantId, member: candidate });
      expect(await saveContactErasureRequest("contato-teste", null, request())).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(mocks.requestContactErasure).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("preserva o redirecionamento de quem só afilia", async () => {
    const redirected = new Error("redirecionamento sintético");
    mocks.requireProductAccess.mockRejectedValueOnce(redirected);
    await expect(saveContactErasureRequest("contato-teste", null, request())).rejects.toBe(redirected);
    expect(mocks.requestContactErasure).not.toHaveBeenCalled();
  });

  it("recusa confirmação ausente ou duplicada e um identificador inválido", async () => {
    const absent = request();
    absent.delete("confirmed");
    const duplicate = request();
    duplicate.append("confirmed", "on");
    expect(await saveContactErasureRequest("contato-teste", null, absent)).toMatchObject({ ok: false, code: "validation" });
    expect(await saveContactErasureRequest("contato-teste", null, duplicate)).toMatchObject({ ok: false, code: "validation" });
    expect(await saveContactErasureRequest("../outro-contato", null, request())).toMatchObject({ ok: false, code: "validation" });
    expect(mocks.requestContactErasure).not.toHaveBeenCalled();
  });
});
