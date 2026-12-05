import { describe, expect, it } from "vitest";
import { buildContactHistory } from "@/modules/contacts/history";
import { shownLink } from "@/modules/contacts/relationship-shape";
import { contactSituation } from "@/modules/contacts/situation";

const now = new Date("2026-12-05T15:00:00Z");
const days = (value: number) => new Date(now.getTime() - value * 86_400_000);

describe("situação do contato", () => {
  const first = (outcome: "open" | "won" | "lost") => ({ funnel: "first_visit", outcome });
  const treatment = (outcome: "open" | "won" | "lost") => ({ funnel: "treatment", outcome });

  it("vira paciente ao fechar a avaliação e ex-paciente ao concluir o tratamento", () => {
    expect(contactSituation([first("open")], days(1), now)).toBe("lead");
    expect(contactSituation([first("lost")], days(900), now)).toBe("lead");
    expect(contactSituation([first("won")], days(1), now)).toBe("patient_active");
    expect(contactSituation([first("won"), treatment("open")], days(1), now)).toBe("patient_active");
    expect(contactSituation([first("won"), treatment("won")], days(900), now)).toBe("ex_patient");
    expect(contactSituation([treatment("won"), treatment("open")], days(1), now)).toBe("patient_active");
  });

  it("tratamento pausado ou um ano de silêncio deixa inativo", () => {
    expect(contactSituation([treatment("lost")], days(1), now)).toBe("patient_inactive");
    expect(contactSituation([treatment("open")], days(366), now)).toBe("patient_inactive");
    expect(contactSituation([first("won")], days(364), now)).toBe("patient_active");
  });
});

describe("ficha do contato", () => {
  it("resume a conversa por dia e conta disparos e oportunidades", () => {
    const history = buildContactHistory({
      lead: { createdAt: days(10), disqualifiedAt: null }, firstMessageAt: null, notes: [], appointments: [], transitions: [], trail: [], names: new Map(),
      messages: [
        { id: "1", role: "user", content: "Oi", createdAt: new Date("2026-12-04T13:00:00Z") },
        { id: "2", role: "assistant", content: "Olá,\ncomo posso ajudar?", createdAt: new Date("2026-12-04T13:01:00Z") },
        { id: "3", role: "user", content: "Quero um implante", createdAt: new Date("2026-12-05T13:00:00Z") },
      ],
      broadcasts: [{ id: "b", sentAt: days(3), campaign: { name: "Recesso" } }],
      opportunities: [{ id: "o", title: "Implante", openedAt: days(5), closedAt: days(2), stage: { name: "Vai iniciar tratamento", pipeline: { name: "Primeira avaliação" } } }],
    });
    expect(history.map(({ kind, title }) => [kind, title])).toEqual([
      ["mensagem", "1 recebida"], ["mensagem", "1 recebida · 1 enviada"], ["oportunidade", "Implante: Vai iniciar tratamento"],
      ["campanha", "Recebeu o disparo Recesso"], ["oportunidade", "Oportunidade aberta: Implante"], ["contato", "Entrou como contato"],
    ]);
    expect(history[1].details).toBe("Última: Olá, como posso ajudar?");
  });

  it("mostra a ligação do ponto de vista de quem está aberto", () => {
    expect(shownLink("responsible_for", true)).toBe("Responsável por");
    expect(shownLink("responsible_for", false)).toBe("Quem é responsável");
    expect(shownLink("referred", false)).toBe("Indicado por");
    expect(shownLink("relative_of", false)).toBe("Parente");
  });
});
