import { describe, expect, it } from "vitest";
import { monthEnd, nextPrice, priceOn, priceOverMonths } from "@/modules/billing/price";
import { priceSchema } from "@/modules/billing/price-service";
import { monthlyAccountPrice } from "@/modules/reports/monthly-import";

const account = {
  planKey: "STARTER" as const,
  prices: [{ priceCents: 40_000, startsOn: "2027-01-01" }, { priceCents: 15_000, startsOn: "2026-09-10" }],
};

describe("valor combinado com a conta", () => {
  it("vira sozinho na data", () => {
    expect(priceOn(account, "2026-12-31").priceCents).toBe(15_000);
    expect(priceOn(account, "2027-01-01").priceCents).toBe(40_000);
    expect(nextPrice(account, "2026-12-05")).toEqual({ priceCents: 40_000, startsOn: "2027-01-01" });
    expect(nextPrice(account, "2027-01-01")).toBeNull();
  });

  it("antes do primeiro registro vale o negociado antigo ou a tabela", () => {
    expect(priceOn(account, "2026-09-09")).toMatchObject({ priceCents: 19_900, negotiated: false });
    expect(priceOn({ ...account, priceCentsOverride: 0 }, "2026-09-09")).toMatchObject({ priceCents: 0, negotiated: true });
    expect(priceOn({ planKey: "STARTER" }, "2026-09-09").priceCents).toBe(19_900);
  });

  it("cada mês entra pelo valor que valia no fim dele", () => {
    expect(monthEnd("2028-02")).toBe("2028-02-29");
    expect(priceOverMonths(account, { year: 2026, month: 11 }, { year: 2027, month: 2 })).toEqual({ months: 4, totalCents: 110_000 });
    expect(priceOverMonths(account, { year: 2027, month: 3 }, { year: 2027, month: 2 })).toEqual({ months: 1, totalCents: 40_000 });
    expect(monthlyAccountPrice(account, "2026-12").priceCents).toBe(15_000);
    expect(monthlyAccountPrice(account, "2027-01").priceCents).toBe(40_000);
  });

  it("aceita reajuste futuro e recusa data que não existe", () => {
    expect(priceSchema.safeParse({ priceCents: 40_000, startsOn: "2027-01-01", note: " " }).data?.note).toBeNull();
    expect(priceSchema.safeParse({ priceCents: 40_000, startsOn: "2027-02-30", note: "" }).success).toBe(false);
    expect(priceSchema.safeParse({ priceCents: -1, startsOn: "2027-01-01", note: "" }).success).toBe(false);
  });
});
