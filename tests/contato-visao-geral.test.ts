import { describe, expect, it } from "vitest";
import { contactOverview } from "@/modules/contacts/overview";

const now = new Date("2026-12-11T12:00:00Z");
const record = (kind: string, status: string, date: string, valueCents: number | null = null) =>
  ({ id: `${kind}-${date}`, kind, status, happenedAt: new Date(date), title: "protese", patientName: null, valueCents });
const read = (records: ReturnType<typeof record>[]) => contactOverview({ records, appointments: [], lastVisitAt: null, patient: true, now });

describe("contactOverview", () => {
  it("avisa quem sumiu depois de aprovar o orçamento", () => {
    const view = read([record("orcamento", "aprovado", "2026-03-10T12:00:00Z", 220000), record("consulta", "realizada", "2026-05-06T21:00:00Z")]);
    expect(view.moods[0]?.detail).toBe("7 meses sem consulta e nada marcado. Confirme se o tratamento terminou.");
  });

  it("põe a consulta de amanhã antes do orçamento em aberto", () => {
    const view = read([record("orcamento", "aberto", "2026-11-01T12:00:00Z", 100), record("consulta", "marcada", "2026-12-12T12:00:00Z")]);
    expect(view.moods.map(({ title }) => title)).toEqual(["Consulta amanhã", "Orçamento parado"]);
  });

  it("ignora orçamento em aberto anterior a um aprovado", () => {
    const view = read([record("orcamento", "aberto", "2026-10-01T12:00:00Z"), record("orcamento", "aprovado", "2026-11-01T12:00:00Z")]);
    expect(view.openQuote).toBeNull();
  });

  it("avisa falta sem remarcação", () => {
    expect(read([record("consulta", "faltou", "2026-11-20T12:00:00Z")]).moods.map(({ title }) => title)).toContain("Faltou na última");
  });
});

describe("sinais do contato", () => {
  it("põe o mais grave primeiro", () => {
    const view = read([record("consulta", "realizada", "2026-05-06T12:00:00Z"), record("orcamento", "aberto", "2026-09-01T12:00:00Z", 100)]);
    expect(view.moods.map(({ key, level }) => `${key}:${level}`)).toEqual(["money:bad", "away:warn"]);
  });

  it("não mostra sinal para quem está em dia", () => {
    const view = read([record("consulta", "realizada", "2026-01-06T12:00:00Z"), record("consulta", "marcada", "2027-01-06T12:00:00Z")]);
    expect(view.moods).toEqual([]);
  });

  it("marca paciente novo e de alto valor", () => {
    const view = read([record("consulta", "realizada", "2026-11-06T12:00:00Z"), record("orcamento", "aprovado", "2026-11-06T12:00:00Z", 600000)]);
    expect(view.moods.map(({ key }) => key)).toEqual(["money", "new"]);
  });
});
