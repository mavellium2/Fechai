import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requirePermission: vi.fn(),
  revalidatePath: vi.fn(),
  decide: vi.fn(),
  setPolicy: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/session", () => ({
  PermissionDeniedError: class extends Error {},
  requirePermission: mocks.requirePermission,
}));
vi.mock("@/modules/admin/support-conversation-access", () => ({
  decideSupportConversationAccess: mocks.decide,
  setSupportConversationPolicy: mocks.setPolicy,
}));

import { PermissionDeniedError } from "@/lib/session";
import { reviewSupportConversationRequest, updateSupportConversationPolicy } from "@/app/(dashboard)/configuracoes/acesso-suporte/actions";
import { settingsAccess, settingsGroups } from "@/app/(dashboard)/configuracoes/sections";

const owner = { id: "owner-a", email: "owner@example.test", tenantId: "clinic-a" };
const member = { userId: owner.id, actorUserId: owner.id, impersonating: false };
const context = { session: { user: { email: owner.email } }, member, tenantId: owner.tenantId };

function input(data: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(data)) form.set(key, value);
  return form;
}

describe("ações de aprovação de acesso de suporte", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requirePermission.mockResolvedValue(context);
    mocks.decide.mockResolvedValue({ ok: true });
    mocks.setPolicy.mockResolvedValue({ ok: true });
  });

  it("recusa alteração e decisão sem a permissão do Dono", async () => {
    mocks.requirePermission.mockRejectedValue(new PermissionDeniedError("conta:gerenciar"));
    await expect(reviewSupportConversationRequest(null, input({ requestId: "pedido", decision: "APPROVED" })))
      .resolves.toMatchObject({ ok: false, code: "forbidden" });
    await expect(updateSupportConversationPolicy(null, input({ required: "false" })))
      .resolves.toMatchObject({ ok: false, code: "forbidden" });
    expect(mocks.decide).not.toHaveBeenCalled();
    expect(mocks.setPolicy).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("recusa uma sessão em nome de outra pessoa e um estado de pedido inválido", async () => {
    mocks.requirePermission.mockResolvedValueOnce({ ...context, member: { ...member, actorUserId: "support-user" } });
    await expect(updateSupportConversationPolicy(null, input({ required: "false" })))
      .resolves.toMatchObject({ ok: false, code: "forbidden" });
    await expect(reviewSupportConversationRequest(null, input({ requestId: "pedido", decision: "PENDING" })))
      .resolves.toMatchObject({ ok: false, code: "validation" });
    expect(mocks.decide).not.toHaveBeenCalled();
    expect(mocks.setPolicy).not.toHaveBeenCalled();
  });

  it("usa a conta e o Dono da sessão e atualiza o aviso apenas após gravar a decisão", async () => {
    const form = input({ requestId: "pedido", decision: "APPROVED", tenantId: "clinic-b", userId: "owner-b" });
    mocks.decide.mockResolvedValueOnce({ ok: false, error: "Pedido expirado." });
    await expect(reviewSupportConversationRequest(null, form)).resolves.toEqual({ ok: false, error: "Pedido expirado." });
    expect(mocks.decide).toHaveBeenCalledWith(owner, "pedido", "APPROVED");
    expect(mocks.revalidatePath).not.toHaveBeenCalled();

    await expect(reviewSupportConversationRequest(null, form)).resolves.toMatchObject({ ok: true });
    expect(mocks.revalidatePath.mock.calls).toEqual([["/configuracoes/acesso-suporte"], ["/inicio"]]);
  });

  it("só inclui a rota no menu do Dono de uma conta ativa", () => {
    const hasLink = (...args: Parameters<typeof settingsAccess>) => settingsGroups(settingsAccess(...args))
      .some(({ items }) => items.some(({ key }) => key === "acesso-suporte"));
    expect(hasLink("OWNER", false, true)).toBe(true);
    expect(hasLink("ADMIN", false, true)).toBe(false);
    expect(hasLink("OWNER", true, true)).toBe(false);
    expect(hasLink("OWNER", false, false)).toBe(false);
  });
});
