import { describe, expect, it } from "vitest";
import { parseMetaStatuses } from "@/modules/whatsapp/meta-events";

const payload = (status: Record<string, unknown>) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: {
            metadata: { phone_number_id: "p1" },
            statuses: [{ id: "wa1", recipient_id: "5511987654321", timestamp: "1790000000", ...status }],
          },
        },
      ],
    },
  ],
});

describe("cobrança no aviso da Meta", () => {
  it("lê categoria e tipo de pricing", () => {
    const [r] = parseMetaStatuses(
      payload({ status: "delivered", pricing: { category: "marketing", type: "regular", billable: true } }),
    );
    expect(r).toMatchObject({ pricingCategory: "marketing", pricingType: "regular" });
  });
  it("pricing.type vence billable", () => {
    const [r] = parseMetaStatuses(
      payload({ status: "sent", pricing: { category: "service", type: "free_customer_service", billable: true } }),
    );
    expect(r.pricingType).toBe("free_customer_service");
  });
  it("sem type, billable decide de forma conservadora", () => {
    const yes = parseMetaStatuses(payload({ status: "sent", pricing: { category: "utility", billable: true } }));
    const no = parseMetaStatuses(payload({ status: "sent", pricing: { category: "utility", billable: false } }));
    expect(yes[0].pricingType).toBe("regular");
    expect(no[0].pricingType).toBe("free");
  });
  it("aviso sem pricing devolve null", () => {
    const [r] = parseMetaStatuses(payload({ status: "read" }));
    expect(r).toMatchObject({ pricingCategory: null, pricingType: null });
  });
});
