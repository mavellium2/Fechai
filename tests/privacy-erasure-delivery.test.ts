import { afterEach, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import type { Member } from "@/lib/session";
import { confirmManualErasure, processErasureDelivery, queueErasureDelivery } from "@/modules/contacts/privacy-erasure-delivery";

const lab = vi.hoisted(() => ({
  google: vi.fn(), icloud: vi.fn(), call: vi.fn(), audit: vi.fn().mockResolvedValue(true),
  delivery: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    contactErasureDelivery: lab.delivery,
    bitrixSyncJob: { findFirst: async () => null },
    $transaction: (run: (tx: unknown) => unknown) => run({ contactErasureDelivery: lab.delivery }),
  },
}));
vi.mock("@/modules/contacts/privacy-erasure-request", () => ({ erasureReviewer: async () => ({ id: "reviewer" }) }));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: lab.audit }));
vi.mock("@/modules/scheduling/google", () => ({ deleteEventFromGoogle: lab.google }));
vi.mock("@/modules/scheduling/icloud", () => ({ deleteIcloudEvent: lab.icloud }));
vi.mock("@/modules/bitrix/integration", () => ({ workerClient: async () => ({ call: lab.call }) }));
vi.mock("@/modules/bitrix/mirror", () => ({ ORIGIN: "lab" }));

afterEach(() => vi.unstubAllEnvs());

it("retoma só falhas externas e mantém Clinicorp e WhatsApp até confirmação manual", async () => {
  vi.stubEnv("ENCRYPTION_KEY", "x".repeat(32));
  vi.stubEnv("LGPD_ERASURE_APPROVALS", JSON.stringify([{ tenantId: "lab", decision: "LAB-1" }]));
  const tx = { contactErasureDelivery: lab.delivery } as unknown as Prisma.TransactionClient;
  const args = ["lab", {} as Member, "protocol"] as const;
  const manual = ["Clinicorp", "WhatsApp"];
  const bitrix = { service: "Bitrix24", connectionKey: "portal", entityTypeId: 3 } as const;
  await queueErasureDelivery(tx, "lab", "protocol", "LAB-1", [
    { service: "Google", eventId: "event", id: "account", calendarId: "calendar", accountEmail: "lab@example.invalid" },
    { service: "iCloud", url: "https://example.invalid/event", appointmentId: "appt", integrationId: "calendar" },
    { ...bitrix, kind: "activity", id: "1", originId: "activity" },
    { ...bitrix, kind: "item", id: "2", originId: "contact" },
  ], new Set(manual));
  const row = lab.delivery.create.mock.calls[0][0].data;
  expect(row.encrypted).not.toContain("lab@example.invalid");
  lab.delivery.findFirst.mockImplementation(async () => ({ ...row }));
  lab.delivery.updateMany.mockImplementation(async ({ data }) => {
    Object.assign(row, data);
    return { count: 1 };
  });
  lab.google.mockResolvedValue(true);
  lab.icloud.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(true);
  lab.call.mockResolvedValueOnce([{ ID: 1 }]).mockResolvedValueOnce(true)
    .mockResolvedValueOnce({ items: [{ id: 99 }] });
  expect(await processErasureDelivery(...args)).toBe(false);
  expect(row.pending).toEqual(["iCloud", "Bitrix24"]);
  expect(lab.call).toHaveBeenCalledWith("crm.activity.delete", { id: "1" });
  expect(lab.call).not.toHaveBeenCalledWith("crm.item.delete", expect.anything());
  expect(lab.audit.mock.calls[0][0].meta).toMatchObject({ removed: 2, remaining: 2, manual });

  lab.call.mockResolvedValueOnce({ items: [{ id: 2 }] }).mockResolvedValueOnce({});
  expect(await processErasureDelivery(...args)).toBe(true);
  expect(lab.google).toHaveBeenCalledTimes(1);
  expect(lab.icloud).toHaveBeenCalledTimes(2);
  expect(lab.call).toHaveBeenCalledWith("crm.item.delete", { entityTypeId: 3, id: "2" });
  expect(row).toMatchObject({ encrypted: null, pending: [], manual });
  expect(lab.delivery.deleteMany).not.toHaveBeenCalled();
  lab.delivery.deleteMany.mockResolvedValue({ count: 1 });
  expect(await confirmManualErasure(...args)).toBe(true);
  expect(lab.audit.mock.calls[2][0].meta).toEqual({ confirmedManually: manual });
});
