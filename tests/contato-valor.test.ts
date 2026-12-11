import { describe, expect, it } from "vitest";
import { contactValue } from "@/modules/contacts/value";

const now = new Date("2026-12-11T12:00:00Z");
const quote = (patientName: string, status: string, date: string, valueCents: number) => ({ patientName, status, happenedAt: new Date(date), valueCents });
const deal = (source: string, outcome: string, valueCents: number) => ({ source, outcome, valueCents, openedAt: new Date("2026-10-01T12:00:00Z") });

describe("valor do contato", () => {
  it("soma os pacientes do número e bate com a lista por paciente", () => {
    const value = contactValue([
      quote("Ana", "aprovado", "2025-01-10T12:00:00Z", 300000),
      quote("Bia", "aprovado", "2026-02-10T12:00:00Z", 100000),
      quote("Caio", "aberto", "2026-11-01T12:00:00Z", 498000),
    ], [], now);
    expect([value.approvedCents, value.openCents]).toEqual([400000, 498000]);
    expect(value.patients.reduce((total, person) => total + person.approvedCents + person.openCents, 0)).toBe(898000);
    expect(value.since).toEqual(new Date("2025-01-10T12:00:00Z"));
  });

  it("deixa fora do aberto o antigo, o recusado e a versão que o paciente não escolheu", () => {
    const value = contactValue([
      quote("Ana", "aberto", "2026-10-01T12:00:00Z", 900),
      quote("ana", "aprovado", "2026-10-05T12:00:00Z", 700),
      quote("Bia", "aberto", "2025-01-01T12:00:00Z", 500),
      quote("Bia", "recusado", "2026-11-01T12:00:00Z", 500),
    ], [], now);
    expect([value.approvedCents, value.openCents]).toEqual([700, 0]);
  });

  it("não conta a oportunidade quando há orçamento, nem a cópia da integração", () => {
    expect(contactValue([quote("Ana", "aprovado", "2026-10-05T12:00:00Z", 700)], [deal("manual", "won", 700)], now).approvedCents).toBe(700);
    const manual = contactValue([], [deal("manual", "open", 200), deal("integration", "open", 999), deal("manual", "lost", 50)], now);
    expect([manual.approvedCents, manual.openCents]).toEqual([0, 200]);
  });

  it("contato só lead não tem valor", () => {
    expect(contactValue([], [], now)).toMatchObject({ approvedCents: 0, openCents: 0, since: null, patients: [] });
  });
});
