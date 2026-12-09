import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ permission: vi.fn(), product: vi.fn(), save: vi.fn(), revalidate: vi.fn() }));
vi.mock("@/lib/session", () => ({ requirePermission: mocks.permission, PermissionDeniedError: class extends Error {} }));
vi.mock("@/lib/require-product", () => ({ requireProductAccess: mocks.product }));
vi.mock("@/modules/privacy/retention-policy", () => ({ saveRetentionPolicy: mocks.save }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { updateRetentionDraft } from "@/app/(dashboard)/configuracoes/retencao/actions";

const member = { tenantId: "clinic", teamRole: "OWNER", actorUserId: "owner", userId: "owner", impersonating: false };
function form() {
  const body = new FormData();
  body.set("tenantId", "other");
  body.set("conversationDays", "90");
  body.set("audioDays", "");
  body.set("auditDays", "365");
  return body;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.permission.mockResolvedValue({ tenantId: member.tenantId, member });
  mocks.save.mockResolvedValue({ ok: true });
});

describe("ajuste da simulação pelo Dono", () => {
  it("usa somente a identidade da sessão e converte uma categoria vazia para null", async () => {
    await expect(updateRetentionDraft(null, form())).resolves.toMatchObject({ ok: true });
    expect(mocks.permission).toHaveBeenCalledWith("conta:gerenciar");
    expect(mocks.save).toHaveBeenCalledWith(member.tenantId, member, { conversationDays: 90, audioDays: null, auditDays: 365 });
    expect(mocks.revalidate).toHaveBeenCalledWith("/configuracoes/retencao");
  });

  it("nega personificação e papéis diferentes do Dono antes de salvar", async () => {
    mocks.permission.mockResolvedValueOnce({ tenantId: member.tenantId, member: { ...member, impersonating: true } });
    await expect(updateRetentionDraft(null, form())).resolves.toMatchObject({ ok: false, code: "forbidden" });
    mocks.permission.mockResolvedValueOnce({ tenantId: member.tenantId, member: { ...member, teamRole: "ADMIN" } });
    await expect(updateRetentionDraft(null, form())).resolves.toMatchObject({ ok: false, code: "forbidden" });
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
