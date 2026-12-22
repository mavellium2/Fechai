import { describe, expect, it } from "vitest";
import {
  autoMapping,
  dailyStartOf,
  missingAudience,
  missingConfirmation,
  namelessPlan,
  type Audience,
  type SendSchedule,
} from "@/app/(dashboard)/disparos/broadcast-draft";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";

const template = (patch: Partial<BroadcastTemplate> = {}) =>
  ({ id: "a", name: "aviso", body: "Oi {{1}}, tudo bem?", parameterCount: 1, mediaFormat: null, ...patch }) as BroadcastTemplate;
const audience = (patch: Partial<Audience> = {}): Audience => ({
  source: "list", listContacts: [{ phone: "5511987654321", name: "Ana" }], variables: [{ source: "firstName", text: "" }],
  media: null, mediaFromColumn: false, file: null, columns: [], mapping: autoMapping([], 1), ...patch,
});
const plan = (a: Audience) =>
  namelessPlan({ ...a, template: template(), templates: [template()], choice: null, chosenAlt: null });
const missing = (a: Audience, t = template()) => missingAudience(t, a, plan(a));

const schedule: SendSchedule = {
  start: "now", date: "", time: "", timezone: "America/Sao_Paulo", windowStart: "09:00", windowEnd: "18:00",
};
const ready = { name: "Aviso", schedule, recent: [], acknowledge: false, consent: true };

describe("Novo disparo · o que falta para revisar", () => {
  it("contatos com nome estão prontos; sem nome pede o que vai no lugar", () => {
    expect(missing(audience())).toEqual([]);
    expect(missing(audience({ listContacts: [] }))).toEqual(["escolha os contatos"]);
    expect(missing(audience({ listContacts: [{ phone: "5511987654321", name: null }] }))).toEqual([
      "escreva o que vai no lugar do nome",
    ]);
  });

  it("mensagem com arquivo no topo exige o arquivo ou a coluna do link", () => {
    const photo = template({ mediaFormat: "IMAGE" });
    expect(missing(audience(), photo)).toEqual(["escolha o arquivo do topo da mensagem"]);
    const sheet = audience({
      source: "file", mediaFromColumn: true, file: new File(["a"], "x.csv"),
      columns: ["telefone", "var_1"], mapping: autoMapping(["telefone", "var_1"], 1),
    });
    expect(missing(sheet, photo)).toEqual(["escolha a coluna com o link do arquivo"]);
  });

  it("planilha pede arquivo, leitura e colunas, nessa ordem", () => {
    const file = new File(["a"], "x.csv");
    expect(missing(audience({ source: "file" }))).toEqual(["escolha o arquivo"]);
    expect(missing(audience({ source: "file", file }))).toEqual(["aguarde a leitura do arquivo"]);
    expect(missing(audience({ source: "file", file, columns: ["x"] }))).toEqual([
      "associe o telefone e os espaços às colunas",
    ]);
  });
});

describe("Novo disparo · o que falta para enviar", () => {
  it("nunca libera o envio sem a autorização dos contatos", () => {
    expect(missingConfirmation(ready)).toEqual([]);
    expect(missingConfirmation({ ...ready, consent: false })).toEqual(["confirme a autorização dos contatos"]);
  });

  it("envio recente exige confirmação", () => {
    expect(missingConfirmation({ ...ready, recent: ["5511987654321"] })).toEqual(["confirme o aviso de envios recentes"]);
    expect(missingConfirmation({ ...ready, recent: ["5511987654321"], acknowledge: true })).toEqual([]);
  });

  it("agendado: a hora de início vira o início da faixa de cada dia", () => {
    const later: SendSchedule = { ...schedule, start: "scheduled", date: "2026-02-01", time: "19:00" };
    expect(dailyStartOf(later)).toBe("19:00");
    expect(missingConfirmation({ ...ready, schedule: later })).toEqual([
      "o último envio precisa ser depois do horário de início",
    ]);
    expect(missingConfirmation({ ...ready, schedule: { ...later, time: "" } })).toEqual(["escolha a data e a hora de início"]);
  });
});
