import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  requireProductAccess: vi.fn(),
  requestContactErasure: vi.fn(),
  reviewContactErasure: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/require-product", () => ({ requireProductAccess: mocks.requireProductAccess }));
vi.mock("@/lib/session", () => ({
  requirePermission: mocks.requirePermission,
  PermissionDeniedError: class PermissionDeniedError extends Error {},
}));
vi.mock("@/modules/contacts/privacy-erasure-request", () => ({
  requestContactErasure: mocks.requestContactErasure,
  reviewContactErasure: mocks.reviewContactErasure,
}));

import { saveContactErasureRequest, saveContactErasureReview } from "@/app/(dashboard)/contatos/[id]/privacy-erasure-actions";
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

function review(decision: "APPROVE" | "RETURN_FOR_REVIEW" = "APPROVE") {
  const form = new FormData();
  form.set("decision", decision);
  form.set("confirmed", "on");
  if (decision === "APPROVE") form.set("reference", "PRIV-123");
  else form.set("returnReason", "RETENTION_PENDING");
  return form;
}

const protocol = "24ba4005-80d4-4a9b-ac9f-2cdbaa0b626f";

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

describe("revisão de solicitação de eliminação na ficha", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePermission.mockResolvedValue({ tenantId: member.tenantId, member });
    mocks.reviewContactErasure.mockResolvedValue({ ok: true });
  });

  it.each(["APPROVE", "RETURN_FOR_REVIEW"] as const)("encaminha %s com a sessão e a versão da ficha", async (decision) => {
    const form = review(decision);
    form.set("tenantId", "conta-do-formulario");
    form.set("actorUserId", "autor-do-formulario");
    form.set("protocol", "protocolo-do-formulario");
    form.set("revision", "101");

    expect(await saveContactErasureReview("contato-teste", protocol, 3, null, form)).toMatchObject({ ok: true });
    expect(mocks.requirePermission).toHaveBeenCalledExactlyOnceWith("pacientes:lgpd");
    expect(mocks.requireProductAccess).toHaveBeenCalledOnce();
    expect(mocks.reviewContactErasure).toHaveBeenCalledExactlyOnceWith(member.tenantId, member, "contato-teste", {
      protocol, revision: 3, decision, confirmed: true,
      reference: decision === "APPROVE" ? "PRIV-123" : null,
      returnReason: decision === "RETURN_FOR_REVIEW" ? "RETENTION_PENDING" : null,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledExactlyOnceWith("/contatos/contato-teste");
  });

  it("recusa atendente delegado, personificação e conta divergente antes de acessar a revisão", async () => {
    for (const candidate of [
      { ...member, teamRole: "AGENT", extraPermissions: ["pacientes:lgpd"] },
      { ...member, impersonating: true },
      { ...member, tenantId: "outra-clinica" },
    ]) {
      mocks.requirePermission.mockResolvedValueOnce({ tenantId: member.tenantId, member: candidate });
      expect(await saveContactErasureReview("contato-teste", protocol, 0, null, review()))
        .toMatchObject({ ok: false, code: "forbidden" });
    }
    expect(mocks.requireProductAccess).not.toHaveBeenCalled();
    expect(mocks.reviewContactErasure).not.toHaveBeenCalled();
  });

  it("recusa identificador inválido, ausência de confirmação e parâmetros duplicados", async () => {
    expect(await saveContactErasureReview("../outro-contato", protocol, 0, null, review()))
      .toMatchObject({ ok: false, code: "validation" });
    const unconfirmed = review();
    unconfirmed.delete("confirmed");
    expect(await saveContactErasureReview("contato-teste", protocol, 0, null, unconfirmed))
      .toMatchObject({ ok: false, code: "validation" });
    for (const [key, value] of [["decision", "RETURN_FOR_REVIEW"], ["reference", "PRIV-124"], ["returnReason", "SCOPE_PENDING"]]) {
      const duplicate = review("RETURN_FOR_REVIEW");
      duplicate.set("reference", "");
      duplicate.append(key, value);
      expect(await saveContactErasureReview("contato-teste", protocol, 0, null, duplicate))
        .toMatchObject({ ok: false, code: "validation" });
    }
    expect(mocks.reviewContactErasure).not.toHaveBeenCalled();
  });

  it("preserva o conflito retornado pelo serviço sem sinalizar atualização", async () => {
    const conflict = { ok: false, error: "Atualize a ficha." };
    mocks.reviewContactErasure.mockResolvedValueOnce(conflict);
    expect(await saveContactErasureReview("contato-teste", protocol, 0, null, review())).toEqual(conflict);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
