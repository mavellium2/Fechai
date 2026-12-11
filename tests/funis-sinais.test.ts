import { describe, expect, it } from "vitest";
import { signalFor, type SignalRecord } from "@/modules/opportunities/signals";

const now = new Date("2026-12-11T12:00:00Z");
const day = (n: number) => new Date(+now - n * 86_400_000);
const quote = (status: string, ago: number, name = "Ana", valueCents = 100_000): SignalRecord => ({ kind: "orcamento", title: "Orçamento", status, happenedAt: day(ago), valueCents, patientName: name });
const visit = (status: string, ago: number): SignalRecord => ({ kind: "consulta", title: "Consulta", status, happenedAt: day(ago), valueCents: null, patientName: "Ana" });

describe("sinais do Clinicorp nos funis", () => {
  it("orçamento aberto vira Orçamento enviado com a soma", () => {
    const s = signalFor([quote("aberto", 10), quote("aberto", 20, "Bia", 50_000)], now);
    expect(s).toMatchObject({ funnel: "first_visit", column: "quote_sent", valueCents: 150_000 });
  });
  it("orçamento já aprovado do mesmo paciente não é sinal", () => {
    expect(signalFor([quote("aberto", 30), quote("aprovado", 10)], now)).toBeNull();
  });
  it("falta sem remarcar vira Faltou", () => {
    expect(signalFor([visit("faltou", 5)], now)).toMatchObject({ column: "no_show" });
    expect(signalFor([visit("faltou", 5), visit("realizada", 2)], now)).toBeNull();
    expect(signalFor([visit("faltou", 5), { ...visit("marcada", -3) }], now)).toBeNull();
  });
  it("paciente com prova e sem voltar há mais de 180 dias vai para Reativação", () => {
    expect(signalFor([visit("realizada", 300)], now)).toMatchObject({ funnel: "reactivation", column: "to_contact" });
    expect(signalFor([visit("realizada", 100)], now)).toBeNull();
  });
  it("cadastro sem consulta nem aprovação não é paciente sumido", () => {
    expect(signalFor([visit("cancelada", 400)], now)).toBeNull();
    expect(signalFor([], now)).toBeNull();
  });
});
