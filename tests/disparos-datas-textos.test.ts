import { describe, expect, it } from "vitest";
import { holidayState, messageCostLabel, scheduleLabel, sendDurationLabel, totalCostLabel } from "@/modules/broadcasts/holiday-copy";

describe("textos da tela de datas comemorativas", () => {
  it("mostra o horário marcado em Brasília", () => {
    expect(scheduleLabel(new Date("2026-12-25T03:00:00Z"))).toBe("25/12 às 00:00");
    expect(scheduleLabel(new Date("2026-12-31T19:00:00Z"))).toBe("31/12 às 16:00");
  });

  it("mostra o custo por mensagem e o total", () => {
    expect(messageCostLabel()).toBe("R$ 0,3217");
    expect(totalCostLabel(926)).toMatch(/297,\d\d/);
    expect(totalCostLabel(0)).toMatch(/0,00/);
  });

  it("estima o tempo a 60 por minuto", () => {
    expect(sendDurationLabel(2)).toBe("cerca de 1 minuto");
    expect(sendDurationLabel(926)).toBe("cerca de 16 minutos");
  });

  it("sem envio: não agendada", () => {
    expect(holidayState([], null)).toMatchObject({ badge: "Não agendada", tone: "neutral" });
  });

  it("agendada com modelo em análise", () => {
    const s = holidayState([{ status: "queued", scheduledAt: new Date("2026-12-25T03:00:00Z") }], "PENDING");
    expect(s).toMatchObject({ badge: "Agendada", headline: "Agendada para 25/12 às 00:00." });
    expect(s.template?.label).toBe("Aguardando aprovação da Meta");
  });

  it("modelo recusado deixa claro que o envio pausa", () => {
    const s = holidayState([{ status: "queued", scheduledAt: null }], "REJECTED");
    expect(s.template).toEqual({ label: "Recusado — o envio fica pausado", tone: "danger" });
  });

  it("pausada e concluída têm texto próprio", () => {
    expect(holidayState([{ status: "paused", scheduledAt: null }], "APPROVED")).toMatchObject({ badge: "Pausada" });
    expect(holidayState([{ status: "completed", scheduledAt: null }], null)).toMatchObject({ badge: "Concluída" });
  });
});
