import { describe, expect, it } from "vitest";
import {
  holidayPhrase, HOLIDAY_SEASON_START, inHolidaySeason, shouldAddHolidayPhrase, type PhraseFacts,
} from "@/modules/broadcasts/holiday-phrase";
import { findHoliday } from "@/modules/broadcasts/holidays";

const base: PhraseFacts = {
  userMessage: "Muito obrigado!", priorAssistantReplies: 2, appointmentConfirmedThisTurn: false,
  toolsUsed: [], humanHandling: false, needsHuman: false, optedOut: false, stopRequested: false,
};
const add = (o: Partial<PhraseFacts>) => shouldAddHolidayPhrase({ ...base, ...o });

describe("frase de Ano Novo: quando entra", () => {
  it.each(["Obrigado!", "obrigada", "Valeu", "Até mais", "tchau", "Agradeço a atenção", "OBRIGADÃO"])("agradecimento/despedida %s", (m) =>
    expect(add({ userMessage: m })).toBe(true));
  it("consulta confirmada neste turno", () =>
    expect(add({ userMessage: "pode ser às 15h", appointmentConfirmedThisTurn: true })).toBe(true));
  it("mensagem neutra não basta", () => expect(add({ userMessage: "qual o endereço?" })).toBe(false));
});

describe("frase de Ano Novo: quando não entra", () => {
  it("nunca na primeira resposta", () => {
    expect(add({ priorAssistantReplies: 0 })).toBe(false);
    expect(add({ priorAssistantReplies: 0, appointmentConfirmedThisTurn: true })).toBe(false);
  });
  it.each(["obrigado, mas ainda sinto dor", "tô com dor de dente, valeu", "muito inchado, obrigado", "sintomas piores, obrigada",
    "Péssimo atendimento, obrigado", "quero fazer uma reclamação, valeu", "vou cancelar, obrigado"])("dor/reclamação: %s", (m) =>
    expect(add({ userMessage: m })).toBe(false));
  it.each(["obrigado, pode parar de mandar", "não quero receber, valeu", "chega, obrigado"])("pedido para parar: %s", (m) =>
    expect(add({ userMessage: m })).toBe(false));
  it("equipe atendendo", () => expect(add({ humanHandling: true })).toBe(false));
  it("transbordo", () => expect(add({ needsHuman: true })).toBe(false));
  it("opt-out e stop", () => {
    expect(add({ optedOut: true })).toBe(false);
    expect(add({ stopRequested: true })).toBe(false);
  });
  it.each(["handoff_to_human", "transfer_to_human", "reschedule_appointment"])("ferramenta %s", (t) => {
    expect(add({ toolsUsed: [t] })).toBe(false);
    expect(add({ toolsUsed: [t], appointmentConfirmedThisTurn: true })).toBe(false);
  });
  it("outras ferramentas não bloqueiam", () => expect(add({ toolsUsed: ["book_appointment"] })).toBe(true));
  it("confirmação com dor não entra", () =>
    expect(add({ userMessage: "estou com muita dor", appointmentConfirmedThisTurn: true })).toBe(false));
});

describe("temporada", () => {
  const endsAt = new Date("2027-01-01T19:00:00Z"); // 31/12 16h BRT = 19:00Z
  const endsNewYear = new Date("2026-12-31T19:00:00Z");
  it("começa em 28/12 00:00 de São Paulo", () => {
    expect(HOLIDAY_SEASON_START).toEqual({ month: 12, day: 28 });
    expect(inHolidaySeason(new Date("2026-12-28T02:59:59Z"), endsNewYear)).toBe(false);
    expect(inHolidaySeason(new Date("2026-12-28T03:00:00Z"), endsNewYear)).toBe(true);
  });
  it("vai até o disparo final", () => {
    expect(inHolidaySeason(new Date("2026-12-31T18:59:00Z"), endsNewYear)).toBe(true);
    expect(inHolidaySeason(new Date("2026-12-31T19:00:01Z"), endsNewYear)).toBe(false);
  });
  it("antes de 28/12 fica de fora", () => expect(inHolidaySeason(new Date("2026-12-24T15:00:00Z"), endsNewYear)).toBe(false));
  it("disparo em janeiro mantém a temporada de dezembro", () => {
    expect(inHolidaySeason(new Date("2026-12-30T12:00:00Z"), endsAt)).toBe(true);
    expect(inHolidaySeason(new Date("2027-01-01T12:00:00Z"), endsAt)).toBe(true);
  });
});

describe("texto", () => {
  it("é curto e sem assinatura", () => {
    const h = findHoliday("ano-novo")!;
    expect(holidayPhrase(h)).toBe(`${h.greeting} ${h.text}`);
    expect(holidayPhrase(h)).not.toMatch(/Um abraço/);
  });
});
