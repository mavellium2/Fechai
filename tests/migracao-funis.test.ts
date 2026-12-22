import { describe, expect, it } from "vitest";
import { lossReasonFor, missedLastVisit, outsideProfile, targetColumn } from "@/modules/opportunities/migration-map";

const now = new Date("2026-12-05T12:00:00Z");
const visit = (startsAt: string, attendance = "unknown", status = "scheduled") => ({ startsAt: new Date(startsAt), attendance, status });

describe("regras da migração para os funis", () => {
  it("troca as etapas de atendimento por Em conversa e os termos de venda pelos da clínica", () => {
    expect(["new", "ai", "waiting_human", "human", "scheduled", "attended", "won", "lost"].map((kind) => targetColumn(kind as "new", false)))
      .toEqual(["new_interest", "with_ai", "waiting_team", "with_team", "scheduled", "attended", "starting_treatment", "resume_later"]);
    expect(targetColumn("scheduled", true)).toBe("no_show");
    expect(targetColumn("attended", true)).toBe("attended");
  });

  it("só marca falta quando a última consulta passada foi falta e não há outra marcada", () => {
    expect(missedLastVisit([visit("2026-12-01T12:00:00Z", "no_show")], now)).toBe(true);
    expect(missedLastVisit([visit("2026-12-01T12:00:00Z", "no_show"), visit("2026-12-10T12:00:00Z")], now)).toBe(false);
    expect(missedLastVisit([visit("2026-11-01T12:00:00Z", "no_show"), visit("2026-12-01T12:00:00Z", "attended")], now)).toBe(false);
    expect(missedLastVisit([visit("2026-12-01T12:00:00Z", "no_show"), visit("2026-12-10T12:00:00Z", "unknown", "canceled")], now)).toBe(true);
    expect(missedLastVisit([], now)).toBe(false);
  });

  it("deixa fora quem não é cliente em potencial, sem perder quem avançou", () => {
    expect(outsideProfile("ai", true)).toBe(true);
    expect(outsideProfile("lost", true)).toBe(true);
    expect(outsideProfile(null, true)).toBe(true);
    expect(outsideProfile("scheduled", true)).toBe(false);
    expect(outsideProfile("ai", false)).toBe(false);
  });

  it("converte o motivo de perda", () => {
    expect(["preco", "concorrente", "adiou", "sumiu", "convenio", null].map(lossReasonFor))
      .toEqual(["price", "competitor", "time", "no_response", "other", "other"]);
  });
});
