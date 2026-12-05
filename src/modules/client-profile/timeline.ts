import { z } from "zod";
import { optionalPastDate } from "@/lib/calendar-date";

/** Histórico do cliente: o que a Mavellium registra e o que o sistema já sabe. Importável por client component. */

export const EVENT_KINDS = [
  { value: "reuniao", label: "Reunião", plural: "Reuniões" },
  { value: "decisao", label: "Decisão", plural: "Decisões" },
  { value: "campanha", label: "Campanha", plural: "Campanhas" },
  { value: "problema", label: "Problema", plural: "Problemas" },
  { value: "contato", label: "Contato", plural: "Contatos" },
  { value: "entrega", label: "Entrega", plural: "Entregas" },
  { value: "anotacao", label: "Anotação", plural: "Anotações" },
] as const;
export type EventKind = (typeof EVENT_KINDS)[number]["value"];
/** `conta` só vem do sistema (plano, acesso, integrações). */
export type TimelineKind = EventKind | "conta";
export const kindLabel = (kind: string) => EVENT_KINDS.find((item) => item.value === kind)?.label ?? "Conta";

/** Encontros contam como "nosso último contato" com quem participou. */
export const CONTACT_KINDS: readonly string[] = ["reuniao", "contato"];

export const eventSchema = z.object({
  id: z.string().min(1).nullable(),
  kind: z.enum(EVENT_KINDS.map((item) => item.value) as [EventKind, ...EventKind[]], { message: "Escolha o tipo" }),
  occurredOn: optionalPastDate("Data inválida: use hoje ou um dia que já passou").refine((value) => value !== null, "Informe a data"),
  title: z.string().trim().min(3, "Dê um título").max(140),
  details: z.string().trim().max(3000).transform((value) => value || null),
  nextSteps: z.string().trim().max(1000).transform((value) => value || null),
  participantKeys: z.array(z.string().min(1)).max(50).transform((keys) => [...new Set(keys)]),
  resolved: z.boolean(),
  resolution: z.string().trim().max(1000).transform((value) => value || null),
}).transform((value) => ({
  ...value,
  occurredOn: value.occurredOn!,
  // Situação e solução só existem para problema.
  resolved: value.kind === "problema" && value.resolved,
  resolution: value.kind === "problema" && value.resolved ? value.resolution : null,
}));
export type EventInput = z.input<typeof eventSchema>;
export type EventData = z.output<typeof eventSchema>;

export type TimelineItem = {
  id: string;
  kind: TimelineKind;
  occurredOn: string;
  /** Desempate dentro do mesmo dia. */
  sortAt: number;
  title: string;
  details: string | null;
  nextSteps: string | null;
  resolution: string | null;
  /** null = não é problema. */
  open: boolean | null;
  participantKeys: string[];
  author: string | null;
  /** Veio do sistema: não se edita nem exclui. */
  automatic: boolean;
};

export const sortTimeline = (items: TimelineItem[]) => [...items].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.sortAt - a.sortAt);

/** O encontro mais recente em que a pessoa esteve. */
export const lastContactWith = (items: TimelineItem[], key: string) =>
  sortTimeline(items).find((item) => CONTACT_KINDS.includes(item.kind) && item.participantKeys.includes(key)) ?? null;

/** "3 h", "2 dias": quanto tempo o número ficou fora. */
export function outageLabel(startedAt: Date, endedAt: Date) {
  const minutes = Math.max(1, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1440)} dias`;
}
