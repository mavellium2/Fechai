import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFind: vi.fn(), tenantUpdate: vi.fn(), requestFind: vi.fn(),
  requestCreate: vi.fn(), requestUpdate: vi.fn(), transaction: vi.fn(), audit: vi.fn(),
  supportAccess: vi.fn(),
}));
const db = vi.hoisted(() => ({
  tenant: { findFirst: mocks.tenantFind, updateMany: mocks.tenantUpdate },
  supportConversationRequest: {
    findFirst: mocks.requestFind, createMany: mocks.requestCreate, updateMany: mocks.requestUpdate,
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { ...db, $transaction: mocks.transaction } }));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: mocks.audit }));
vi.mock("@/modules/admin/support-access", () => ({ currentSupportAccess: mocks.supportAccess }));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: vi.fn() }));

import {
  decideSupportConversationAccess, getSupportConversationAccess, hasPendingSupportConversationRequest,
  hasSupportConversationAccess, requestSupportConversationAccess, setSupportConversationPolicy,
} from "@/modules/admin/support-conversation-access";

const NOW = new Date("2026-12-08T14:30:00Z");
const TOMORROW = new Date("2026-12-09T14:30:00Z");
const actor = { id: "admin-support", email: "support@example.test" };
const owner = { id: "owner", tenantId: "clinic-a", email: "owner@example.test" };
const scope = {
  tenantId: owner.tenantId, accessId: "access-1", actorId: actor.id, ticket: "SUP-264", reason: "Investigar a entrega no atendimento.",
};
const requestId = "b8257976-f123-4215-bc8a-ec8c2558686b";

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  mocks.transaction.mockImplementation((run: (transaction: typeof db) => unknown) => run(db));
  mocks.tenantFind.mockResolvedValue({ id: owner.tenantId, supportConversationApprovalRequired: true, supportConversationRequests: [] });
  mocks.tenantUpdate.mockResolvedValue({ count: 1 });
  mocks.requestCreate.mockResolvedValue({ count: 1 });
  mocks.requestUpdate.mockResolvedValue({ count: 1 });
  mocks.audit.mockResolvedValue(true);
  mocks.supportAccess.mockResolvedValue(scope);
});

afterEach(() => vi.useRealTimers());

describe("autorização de conversas do suporte", () => {
  it("consulta a clínica ativa e exige aprovação válida para o escopo quando a política pede", async () => {
    mocks.tenantFind.mockResolvedValue(null);
    expect(await getSupportConversationAccess(scope)).toEqual({ required: true, request: null });
    expect(await hasSupportConversationAccess(scope)).toBe(false);
    const [{ where }] = mocks.tenantFind.mock.lastCall!;
    expect(where).toMatchObject({ id: owner.tenantId, status: "active", OR: [
      { supportConversationApprovalRequired: false },
      { supportConversationRequests: { some: {
        tenantId: owner.tenantId, actorId: actor.id, status: "APPROVED", expiresAt: { gt: NOW },
      } } },
    ] });
    const key = where.OR[1].supportConversationRequests.some.scopeKey;
    const whereFor = () => mocks.tenantFind.mock.lastCall![0].where.OR[1].supportConversationRequests.some;
    await hasSupportConversationAccess({ ...scope, actorId: "other", accessId: "access-2" });
    expect(whereFor().scopeKey).not.toBe(key);
    await hasSupportConversationAccess({ ...scope, ticket: "SUP-265" });
    expect(whereFor().scopeKey).not.toBe(key);
    await hasSupportConversationAccess({ ...scope, ticket: "sup-264", accessId: "access-3" });
    expect(whereFor().scopeKey).toBe(key);
  });

  it("registra um só pedido por chamado durante as 24 horas", async () => {
    expect(await requestSupportConversationAccess({ ...actor, id: "other" }, scope)).toMatchObject({ ok: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
    mocks.supportAccess.mockResolvedValueOnce(null);
    expect(await requestSupportConversationAccess(actor, scope)).toMatchObject({ ok: false });
    expect(mocks.requestCreate).not.toHaveBeenCalled();

    expect(await requestSupportConversationAccess(actor, scope)).toEqual({ ok: true, created: true });
    const data = mocks.requestCreate.mock.lastCall![0].data;
    expect(data).toMatchObject({
      tenantId: owner.tenantId, actorId: actor.id, ticket: scope.ticket, reason: scope.reason,
      requestedAt: NOW, expiresAt: TOMORROW, status: "PENDING",
    });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      event: "admin.support_conversations_requested", tenantId: owner.tenantId,
      target: { type: "SupportConversationRequest", id: data.id },
      meta: { accessId: scope.accessId, ticket: scope.ticket, reason: scope.reason, expiresAt: TOMORROW.toISOString() },
    }), db);

    mocks.requestFind.mockResolvedValueOnce({ expiresAt: TOMORROW });
    const newAccess = { ...scope, accessId: "access-2" };
    mocks.supportAccess.mockResolvedValueOnce(newAccess);
    expect(await requestSupportConversationAccess(actor, newAccess)).toEqual({ ok: true, created: false });
    expect(mocks.requestCreate).toHaveBeenCalledOnce();
    expect(mocks.requestUpdate).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledOnce();
  });

  it("renova o id do pedido vencido e torna a troca de ciclo condicional", async () => {
    mocks.requestFind.mockResolvedValueOnce({ id: requestId, expiresAt: NOW });
    expect(await requestSupportConversationAccess(actor, scope)).toEqual({ ok: true, created: true });
    const [change] = mocks.requestUpdate.mock.lastCall!;
    expect(change.where).toMatchObject({ tenantId: owner.tenantId, expiresAt: { lte: NOW } });
    expect(change.data).toMatchObject({ status: "PENDING", requestedAt: NOW, expiresAt: TOMORROW });
    expect(change.data.id).not.toBe(requestId);
  });

  it("confere o Dono na clínica ativa e revoga somente a aprovação ainda válida", async () => {
    mocks.requestFind.mockResolvedValue({ ticket: scope.ticket, scopeKey: "private", expiresAt: TOMORROW });
    expect(await decideSupportConversationAccess(owner, requestId, "REVOKED")).toEqual({ ok: true });
    const [change] = mocks.requestUpdate.mock.lastCall!;
    expect(change).toMatchObject({
      where: {
        id: requestId, tenantId: owner.tenantId, status: "APPROVED", expiresAt: { gt: NOW },
        tenant: {
          status: "active", supportConversationApprovalRequired: true,
          users: { some: { id: owner.id, tenantId: owner.tenantId, role: "OWNER", teamRole: "OWNER", active: true } },
        },
      },
      data: { status: "REVOKED" },
    });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      event: "admin.support_conversations_revoked", tenantId: owner.tenantId,
    }), db);

    mocks.requestFind.mockResolvedValueOnce(null);
    expect(await decideSupportConversationAccess({ ...owner, tenantId: "clinic-b" }, requestId, "APPROVED")).toMatchObject({ ok: false });
    expect(mocks.requestUpdate).toHaveBeenCalledOnce();
  });

  it("faz a alteração do pedido falhar com a transação se a auditoria não confirmar", async () => {
    mocks.requestFind.mockResolvedValue({ ticket: scope.ticket, scopeKey: "private", expiresAt: TOMORROW });
    mocks.audit.mockResolvedValueOnce(false);
    expect(await decideSupportConversationAccess(owner, requestId, "APPROVED")).toMatchObject({ ok: false });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    await expect(mocks.transaction.mock.results[0].value).rejects.toThrow("auditoria");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ event: "admin.support_conversations_approved" }), db);
  });

  it("encerra os pedidos antigos ao voltar a exigir aprovação", async () => {
    mocks.tenantFind.mockResolvedValueOnce({ supportConversationApprovalRequired: false });
    expect(await setSupportConversationPolicy(owner, true)).toEqual({ ok: true });
    expect(mocks.requestUpdate).toHaveBeenCalledExactlyOnceWith({
      where: { tenantId: owner.tenantId, expiresAt: { gt: NOW }, status: { in: ["PENDING", "APPROVED"] } },
      data: { expiresAt: NOW, status: "REVOKED" },
    });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      event: "admin.support_conversations_policy_changed", tenantId: owner.tenantId, meta: { endedRequests: 1 },
    }), db);
  });

  it("consulta somente a existência de um pedido ativo ao montar o aviso do Dono", async () => {
    mocks.requestFind.mockResolvedValue({ id: requestId });
    expect(await hasPendingSupportConversationRequest(owner.tenantId)).toBe(true);
    expect(mocks.requestFind).toHaveBeenCalledExactlyOnceWith({
      where: {
        tenantId: owner.tenantId, status: "PENDING", expiresAt: { gt: NOW },
        tenant: {
          id: owner.tenantId, status: "active", users: { none: { role: "SUPERADMIN" } },
          supportConversationApprovalRequired: true,
        },
      },
      select: { id: true },
    });
  });
});
