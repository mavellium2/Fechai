import { describe, expect, it } from "vitest";
import { inTopic, type HistoryEntry } from "@/modules/contacts/history";
import { patientCards } from "@/modules/contacts/patients";

const now = new Date("2026-12-11T12:00:00Z");
const record = (patientName: string, kind: string, status: string, date: string, valueCents: number | null = null) =>
  ({ id: `${patientName}-${date}`, kind, status, happenedAt: new Date(date), title: "protese", patientName, valueCents });

describe("pacientes do número", () => {
  it("separa o que é de cada pessoa, mesmo sem cadastro lido", () => {
    const cards = patientCards([], [
      record("Ana Souza", "consulta", "realizada", "2026-11-01T12:00:00Z"),
      record("ana  souza", "consulta", "marcada", "2026-12-20T12:00:00Z"),
      record("Bia Souza", "orcamento", "aberto", "2026-11-18T12:00:00Z", 480000),
      record("Bia Souza", "consulta", "faltou", "2026-11-02T12:00:00Z"),
    ], [], now);
    expect(cards.map(({ name, visits, misses, id }) => ({ name, visits, misses, id }))).toEqual([
      { name: "Ana Souza", visits: 1, misses: 0, id: null },
      { name: "Bia Souza", visits: 0, misses: 1, id: null },
    ]);
    expect(cards[0].nextVisitAt).toEqual(new Date("2026-12-20T12:00:00Z"));
    expect(cards[1].openQuote?.valueCents).toBe(480000);
  });

  it("contato só lead não tem paciente", () => {
    expect(patientCards([], [], [], now)).toEqual([]);
  });
});

describe("filtros do histórico", () => {
  it("orçamento é oportunidade e o que o agente marcou entra no filtro dele", () => {
    const entry = (extra: Partial<HistoryEntry>): HistoryEntry => ({ id: "1", at: now, kind: "clinicorp", title: "", details: null, ...extra });
    expect(inTopic(entry({ quote: true }), "oportunidades")).toBe(true);
    expect(inTopic(entry({}), "consultas")).toBe(true);
    expect(inTopic(entry({ kind: "consulta", agent: true }), "agente")).toBe(true);
  });
});
