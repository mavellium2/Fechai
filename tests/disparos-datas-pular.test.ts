import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BroadcastCampaign, BroadcastRecipient } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  connection: vi.fn(),
  send: vi.fn(),
  update: vi.fn(),
  leadFind: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  whatsappBlockedNumber: { findUnique: vi.fn(async () => null) },
  lead: { findFirst: mocks.leadFind },
  user: { findFirst: vi.fn(async () => null) },
  broadcastCampaign: { findFirst: vi.fn(async () => ({ status: "queued" })) },
  broadcastRecipient: { findFirst: vi.fn(), update: vi.fn(), updateMany: mocks.update },
  message: { create: vi.fn() },
  $transaction: vi.fn(async () => [{}, { id: "message-a" }]),
} }));
vi.mock("@/modules/broadcasts/connection", () => ({ getBroadcastConnection: mocks.connection }));
vi.mock("@/modules/broadcasts/holiday-claims", () => ({
  claimHolidayGreeting: mocks.claim,
  releaseHolidayGreeting: mocks.release,
}));
vi.mock("@/modules/crm/conversation", () => ({
  getOrCreateConversation: vi.fn(async () => ({ lead: { status: "new" }, conversation: { id: "conversation-a" } })),
}));
vi.mock("@/modules/whatsapp/instances", () => ({ setConversationChannel: vi.fn() }));
vi.mock("@/modules/report-events/message-purpose", () => ({ recordMessageContext: vi.fn() }));
vi.mock("@/modules/broadcasts/receipts", () => ({ reconcileBroadcastReceipts: vi.fn(async () => {}) }));
vi.mock("@/modules/whatsapp/contact-suppression", () => ({ isContactSuppressed: vi.fn(async () => false) }));
import { sendBroadcastRecipient } from "@/modules/broadcasts/send";
import { MetaCloudProvider, MetaBroadcastRejected } from "@/modules/whatsapp/meta";

const newYear = { id: "data-ano-novo-2027-tenant-a-1", tenantId: "tenant-a", phoneNumberId: "number-a", template: { name: "feliz_ano_novo" } } as unknown as BroadcastCampaign;
const christmas = { ...newYear, id: "data-natal-2026-tenant-a-1" } as BroadcastCampaign;
const otherTenant = { ...newYear, id: "data-ano-novo-2027-tenant-b-1" } as BroadcastCampaign;
const recipient = { id: "person", phone: "5511987654321", status: "pending", isTest: false, parameters: [] } as unknown as BroadcastRecipient;
const provider = new MetaCloudProvider({ phoneNumberId: "number-a", businessAccountId: "business-a", accessToken: "fake" });
provider.sendBroadcastTemplate = mocks.send;
const connection = { phoneNumberId: "number-a", displayPhone: null, provider };
const claimInput = { tenantId: "tenant-a", conversationId: "conv-1", leadId: "lead-1", holidayKey: "ano-novo", year: 2027, via: "broadcast" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.connection.mockResolvedValue(connection);
  mocks.update.mockResolvedValue({ count: 1 });
  mocks.send.mockResolvedValue("wamid.1");
  mocks.claim.mockResolvedValue(true);
  mocks.leadFind.mockImplementation(async (args: { where: { phone?: unknown; optedOut?: unknown } }) =>
    args.where.phone && "conversation" in args.where ? { id: "lead-1", conversation: { id: "conv-1" } } : null);
});

describe("disparo final de Ano Novo", () => {
  it("pula quem já tem registro, sem enviar", async () => {
    mocks.claim.mockResolvedValue(false);
    await expect(sendBroadcastRecipient(newYear, recipient, connection)).resolves.toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: "person", status: "sending" },
      data: expect.objectContaining({ status: "skipped", error: expect.stringContaining("Ano Novo") }),
    }));
  });

  it("pula quem o agente já cumprimentou durante o disparo", async () => {
    // A reserva é feita só na hora do envio: o claim do agente feito antes devolve false.
    mocks.claim.mockResolvedValueOnce(false);
    await sendBroadcastRecipient(newYear, recipient, connection);
    expect(mocks.claim).toHaveBeenCalledTimes(1);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("envia e registra quem não tem, no escopo da conta", async () => {
    await expect(sendBroadcastRecipient(newYear, recipient, connection)).resolves.toBe(true);
    expect(mocks.claim).toHaveBeenCalledWith(claimInput);
    expect(mocks.leadFind).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: "tenant-a" }),
    }));
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("falha definitiva libera a reserva", async () => {
    mocks.send.mockRejectedValue(new MetaBroadcastRejected("recusado"));
    await expect(sendBroadcastRecipient(newYear, recipient, connection)).resolves.toBe(false);
    expect(mocks.release).toHaveBeenCalledWith(claimInput);
  });

  it("resultado incerto (unknown) mantém a reserva", async () => {
    mocks.send.mockRejectedValue(new Error("timeout"));
    await sendBroadcastRecipient(newYear, recipient, connection);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "unknown" }),
    }));
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it("sem lead ou conversa, envia normalmente", async () => {
    mocks.leadFind.mockResolvedValue(null);
    await expect(sendBroadcastRecipient(newYear, recipient, connection)).resolves.toBe(true);
    expect(mocks.claim).not.toHaveBeenCalled();
  });

  it.each([["Natal", christmas], ["Ano Novo de outra conta", otherTenant]])("não afeta %s", async (_n, campaign) => {
    await expect(sendBroadcastRecipient(campaign, recipient, connection)).resolves.toBe(true);
    expect(mocks.claim).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
});
