import { eventSchema, lastContactWith, outageLabel, type TimelineItem } from "@/modules/client-profile/timeline";
import { describe, expect, it } from "vitest";
import { brandSchema, parseColors, parseContext, partnersSchema } from "@/modules/client-profile/context";
import { sniffMedia } from "@/modules/client-profile/media-file";
import { areaOf } from "@/modules/product-usage/areas";
import { attentionPoints, byPerson, summarize, type UsageEvent } from "@/modules/product-usage/summary";

const event = (userId: string, iso: string, kind: "visit" | "action", label: string, count = 1): UsageEvent => ({ userId, at: new Date(iso), kind, label, count });

describe("uso do Fechai pela equipe do cliente", () => {
  // 07/12/2026 é segunda; 12h UTC = 9h em Brasília.
  const events = [event("a", "2026-12-07T12:00:00Z", "visit", "crm", 3), event("a", "2026-12-07T12:30:00Z", "action", "Enviou mensagem a um contato"), event("b", "2026-12-08T20:00:00Z", "visit", "agenda")];

  it("soma por dia e hora de Brasília e ordena o que mais usam", () => {
    const usage = summarize(events);
    expect(usage).toMatchObject({ total: 5, activeDays: 2, peakWeekday: 1, peakHour: 9 });
    expect(usage.areas).toEqual([{ label: "CRM", count: 3 }, { label: "Agenda", count: 1 }]);
  });

  it("mostra quem mais usa, inclusive quem nunca usou", () => {
    const people = byPerson(events, ["c", "b", "a"].map((id) => ({ id, name: id, lastSeenAt: null })));
    expect(people.map((person) => [person.id, person.total, person.favorite])).toEqual([["a", 4, "CRM"], ["b", 1, "Agenda"], ["c", 0, null]]);
    expect(summarize([]).peakHour).toBeNull();
  });

  it("só conta telas do painel", () => {
    expect(areaOf("/crm/123")).toBe("crm");
    expect(areaOf("/admin/clientes")).toBeNull();
  });

  it("aponta o que pede contato", () => {
    const base = { now: new Date("2026-12-20T00:00:00Z"), logins: 2, lastSeenAt: new Date("2026-12-19T00:00:00Z"), whatsappConnected: true, trialEndsAt: null, openQuestions: 0, leads: 10, previousLeads: 11 };
    expect(attentionPoints(base)).toEqual([]);
    expect(attentionPoints({ ...base, lastSeenAt: new Date("2026-12-01T00:00:00Z"), whatsappConnected: false, leads: 2 })).toHaveLength(3);
  });
});

describe("parceiros, marca e arquivos", () => {
  it("normaliza cores e recusa link que não seja https", () => {
    expect(parseColors("#1a2b3c, F4B400")).toBe("#1A2B3C, #F4B400");
    expect(parseColors("azul")).toBeNull();
    expect(brandSchema.safeParse({ brandColors: "", brandFonts: "", mediaFolder: "javascript:alert(1)", brandNotes: "" }).success).toBe(false);
  });

  it("guarda só o preenchido e apaga o nome do sistema quando não é outro", () => {
    const empty = { marketingCompany: "", marketingContact: "", trafficCompany: "", trafficContact: "", adBudget: "", managementSystem: "", managementSystemOther: "x", startedOn: "", origin: "", goals: "", difficulties: "", results: "" };
    expect(parseContext(partnersSchema.parse({ ...empty, adBudget: "150000" }))).toEqual({ adBudget: "150000" });
  });

  it("reconhece o arquivo pelo conteúdo e recusa SVG", () => {
    expect(sniffMedia(new TextEncoder().encode("%PDF-1.7"))?.extension).toBe("pdf");
    expect(sniffMedia(new TextEncoder().encode("<svg xmlns"))).toBeNull();
  });
});

describe("histórico do cliente", () => {
  const input = { id: null, kind: "reuniao" as const, occurredOn: "2026-01-10", title: "Reunião", details: "", nextSteps: "", participantKeys: ["a", "a"], resolved: true, resolution: "feito" };
  const item = (id: string, kind: TimelineItem["kind"], occurredOn: string, participantKeys: string[]): TimelineItem =>
    ({ id, kind, occurredOn, sortAt: 0, title: id, details: null, nextSteps: null, resolution: null, open: null, participantKeys, author: null, automatic: false });

  it("só problema tem situação, e a data não pode ser futura", () => {
    expect(eventSchema.parse(input)).toMatchObject({ resolved: false, resolution: null, participantKeys: ["a"] });
    expect(eventSchema.parse({ ...input, kind: "problema" })).toMatchObject({ resolved: true, resolution: "feito" });
    expect(eventSchema.safeParse({ ...input, occurredOn: "2999-01-01" }).success).toBe(false);
    expect(eventSchema.safeParse({ ...input, occurredOn: "" }).success).toBe(false);
  });

  it("acha o último encontro com a pessoa", () => {
    const items = [item("antiga", "reuniao", "2026-01-01", ["a"]), item("decisao", "decisao", "2026-03-01", ["a"]), item("ligacao", "contato", "2026-02-01", ["a"]), item("outra", "reuniao", "2026-04-01", ["b"])];
    expect(lastContactWith(items, "a")?.id).toBe("ligacao");
    expect(lastContactWith(items, "c")).toBeNull();
  });

  it("diz quanto tempo o número ficou fora", () => {
    const start = new Date("2026-01-01T00:00:00Z");
    expect([30, 180, 4320].map((minutes) => outageLabel(start, new Date(start.getTime() + minutes * 60_000)))).toEqual(["30 min", "3 h", "3 dias"]);
  });
});
