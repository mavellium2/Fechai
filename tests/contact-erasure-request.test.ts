import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const { audit, db, tx } = vi.hoisted(() => {
  const tx = {
    user: { findFirst: vi.fn() },
    userUnit: { findMany: vi.fn() },
    lead: { findFirst: vi.fn() },
    contactErasureRequest: { createMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  };
  return { tx, db: { ...tx, $transaction: vi.fn() }, audit: vi.fn() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: audit }));

import { loadContactErasureRequest, requestContactErasure, reviewContactErasure } from "@/modules/contacts/privacy-erasure-request";

const owner: Member = { tenantId: "conta-a", userId: "dono", actorUserId: "dono", teamRole: "OWNER", impersonating: false };
const input = { reason: "TITULAR", confirmed: true };
const leadId = "contato-sintético";
const protocol = "24ba4005-80d4-4a9b-ac9f-2cdbaa0b626f";
const approval = { protocol, revision: 0, decision: "APPROVE", reference: " priv-123 ", returnReason: null, confirmed: true };
const awaitingReview = { protocol, status: "PENDING", revision: 0, reviewReference: null, returnReason: null };

beforeEach(() => {
  vi.resetAllMocks();
  tx.user.findFirst.mockResolvedValue({ teamRole: "OWNER", extraPermissions: [] });
  tx.lead.findFirst.mockResolvedValue({ id: leadId, erasureRequest: null });
  tx.contactErasureRequest.createMany.mockResolvedValue({ count: 1 });
  audit.mockResolvedValue(true);
  db.$transaction.mockImplementation((run) => run(tx));
});

describe("decisão sobre pedido de eliminação", () => {
  beforeEach(() => {
    tx.userUnit.findMany.mockResolvedValue([]);
    tx.lead.findFirst.mockResolvedValue({ erasureRequest: awaitingReview });
    tx.contactErasureRequest.updateMany.mockResolvedValue({ count: 1 });
  });

  it("nega a decisão quando o papel atual já não é Dono/Admin mesmo com a permissão delegada", async () => {
    tx.user.findFirst.mockResolvedValueOnce({ teamRole: "AGENT", extraPermissions: ["pacientes:lgpd"] });
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, approval)).resolves.toMatchObject({ ok: false });
    expect(tx.lead.findFirst).not.toHaveBeenCalled();
    expect(tx.contactErasureRequest.updateMany).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("valida o comprovante e rejeita protocolo, revisão e motivos inválidos sem consultar a ficha", async () => {
    for (const data of [
      { protocol: "outro-protocolo" },
      { revision: -1 },
      { revision: 0.5 },
      { reference: "Nome sintético livre" },
      { confirmed: false },
      { decision: "RETURN_FOR_REVIEW", returnReason: "Informação pessoal livre" },
    ]) {
      await expect(reviewContactErasure(owner.tenantId, owner, leadId, { ...approval, ...data }))
        .resolves.toMatchObject({ ok: false });
    }
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("salva a aprovação com controle de concorrência e audita somente o protocolo e categorias", async () => {
    tx.user.findFirst.mockResolvedValueOnce({ teamRole: "ADMIN", extraPermissions: [] });
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, approval)).resolves.toEqual({ ok: true });
    expect(tx.contactErasureRequest.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { tenantId: owner.tenantId, leadId, protocol, revision: 0, status: "PENDING" },
      data: { status: "APPROVED", reviewReference: "PRIV-123", returnReason: null, revision: { increment: 1 }, reviewedAt: expect.any(Date) },
    });
    expect(audit).toHaveBeenCalledExactlyOnceWith({
      event: "privacy.contact_erasure_reviewed", tenantId: owner.tenantId,
      actor: { id: owner.userId, role: "ADMIN" },
      target: { type: "ContactErasureRequest", id: protocol },
      meta: { fromStatus: "PENDING", status: "APPROVED", reason: null, revision: 1 },
    }, tx);
  });

  it("aceita reenvio idêntico da última decisão e recusa revisão antiga ou protocolo divergente", async () => {
    tx.lead.findFirst.mockResolvedValue({
      erasureRequest: { ...awaitingReview, status: "APPROVED", revision: 1, reviewReference: "PRIV-123" },
    });
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, approval)).resolves.toEqual({ ok: true });
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, { ...approval, reference: "PRIV-124" }))
      .resolves.toMatchObject({ ok: false });
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, { ...approval, protocol: "34ba4005-80d4-4a9b-ac9f-2cdbaa0b626f" }))
      .resolves.toMatchObject({ ok: false });
    expect(tx.contactErasureRequest.updateMany).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("não audita a decisão concorrente que perdeu e aborta a devolução quando a auditoria falha", async () => {
    const returned = { ...approval, decision: "RETURN_FOR_REVIEW", returnReason: "RETENTION_PENDING" };
    tx.contactErasureRequest.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, returned)).resolves.toMatchObject({ ok: false });
    expect(audit).not.toHaveBeenCalled();

    audit.mockResolvedValueOnce(false);
    await expect(reviewContactErasure(owner.tenantId, owner, leadId, returned)).resolves.toMatchObject({ ok: false });
    await expect(db.$transaction.mock.results[1].value).rejects.toThrow("auditoria");
    expect(audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      meta: { fromStatus: "PENDING", status: "CHANGES_REQUESTED", reason: "RETENTION_PENDING", revision: 1 },
    }), tx);
  });
});

describe("solicitação de eliminação do titular", () => {
  it("recusa sem confirmar, com motivo livre, em personificação ou em outra conta", async () => {
    for (const [tenantId, member, payload] of [
      [owner.tenantId, owner, { ...input, confirmed: "on" }],
      [owner.tenantId, owner, { ...input, reason: "Informação pessoal" }],
      [owner.tenantId, { ...owner, impersonating: true }, input],
      [owner.tenantId, { ...owner, actorUserId: "suporte" }, input],
      ["conta-b", owner, input],
    ] as const) {
      await expect(requestContactErasure(tenantId, member, leadId, payload)).resolves.toMatchObject({ ok: false });
    }
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("revalida o membro e grava a trilha só com protocolo e categoria na mesma transação", async () => {
    const result = await requestContactErasure(owner.tenantId, owner, leadId, input);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("O protocolo de teste não foi registrado.");
    expect(tx.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: owner.userId, tenantId: owner.tenantId, role: "OWNER", active: true, tenant: { status: "active" } },
    }));
    expect(tx.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: leadId, tenantId: owner.tenantId, isTest: false, tenant: { status: "active" } },
    }));
    expect(audit).toHaveBeenCalledWith({
      event: "privacy.contact_erasure_requested", tenantId: owner.tenantId,
      actor: { id: owner.userId, role: "OWNER" },
      target: { type: "ContactErasureRequest", id: result.protocol }, meta: { reason: "TITULAR" },
    }, tx);
  });

  it("cancela a transação se falhar a gravação do evento obrigatório", async () => {
    audit.mockResolvedValue(false);
    await expect(requestContactErasure(owner.tenantId, owner, leadId, input)).resolves.toMatchObject({ ok: false });
    await expect(db.$transaction.mock.results[0].value).rejects.toThrow("auditoria");
  });

  it("não divulga o protocolo se a conta ativa ou a permissão mudou", async () => {
    tx.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ teamRole: "VIEWER", extraPermissions: [] });
    await expect(requestContactErasure(owner.tenantId, owner, leadId, input)).resolves.toMatchObject({ ok: false });
    await expect(loadContactErasureRequest(owner.tenantId, owner, leadId)).resolves.toBeNull();
    expect(tx.lead.findFirst).not.toHaveBeenCalled();
  });
});
