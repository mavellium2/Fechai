/**
 * Mensagens automáticas da conversa de criação (roteiro de entrada, "Cartão de
 * lembrete" e "Cartão de retomada"). Nada liga sozinho: aqui só se montam os
 * parâmetros da PROPOSTA; quem liga é o botão Aplicar do cartão (e o cartão
 * pede confirmação, porque as duas funções enviam mensagem ao contato).
 */
import type { CapabilityKey, ChangeView } from "../types";
import type { AgentFunction } from "./types";
import type { Niche } from "@/modules/agent-profile/fields";

export type AutomaticKind = "lembrete" | "retomada";

export const AUTOMATIC_CAPABILITY: Record<AutomaticKind, CapabilityKey> = { lembrete: "reminder", retomada: "follow_up" };

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Quais mensagens automáticas as tarefas (B3) e a função (B1) pedem. */
export function automaticKinds(tasks: readonly string[], role: AgentFunction | null): AutomaticKind[] {
  const kinds = new Set<AutomaticKind>();
  if (role === "confirmar_horarios") kinds.add("lembrete");
  if (role === "retomar") kinds.add("retomada");
  for (const task of tasks.map(plain)) {
    if (/lembr|confirm\w*\s+(o\s+|a\s+|os\s+|as\s+)?(hora|consulta|visita|agend|presen)/.test(task)) kinds.add("lembrete");
    if (/retom|sumiu|sumir|parou de responder|nao respond|follow|insist|orcament/.test(task)) kinds.add("retomada");
  }
  return [...kinds];
}

/** Já houve cartão (pendente, aplicado ou recusado) desta mensagem para este agente? Então não propõe de novo. */
export function pendingAutomatic(kinds: readonly AutomaticKind[], changes: readonly Pick<ChangeView, "capabilityKey" | "status">[]): AutomaticKind[] {
  return kinds.filter((kind) => !changes.some((c) => c.capabilityKey === AUTOMATIC_CAPABILITY[kind] && ["pending", "applied", "rejected"].includes(c.status)));
}

type Day = { open: string; close: string };
const hourOf = (time: string) => Number(time.slice(0, 2)) + Number(time.slice(3, 5)) / 60;

function openDays(hours: unknown): Day[] {
  if (!hours || typeof hours !== "object") return [];
  return Object.values(hours as Record<string, unknown>).filter(
    (d): d is Day => !!d && typeof d === "object" && typeof (d as Day).open === "string" && typeof (d as Day).close === "string",
  );
}

/** Janela de envio dentro do horário de atendimento (padrão das 9h às 18h). */
export function windowWithin(hours: unknown): { startHour: number; endHour: number } {
  const days = openDays(hours);
  if (!days.length) return { startHour: 9, endHour: 18 };
  const startHour = Math.min(23, Math.ceil(Math.max(...days.map((d) => hourOf(d.open)))));
  const endHour = Math.max(1, Math.floor(Math.min(...days.map((d) => hourOf(d.close)))));
  return startHour < endHour ? { startHour, endHour } : { startHour: 9, endHour: 18 };
}

const pad = (n: number) => String(n).padStart(2, "0");

const NOUN: Record<Niche, string> = { odontologia: "sua consulta", imobiliaria: "sua visita", outro: "seu horário" };

function nounOf(niche: Niche): string {
  return NOUN[niche] ?? NOUN.outro;
}

/** Cartão de lembrete: um dia antes, só no horário de atendimento. Parar quando responder é da própria função. */
export function reminderParams(niche: Niche, hours: unknown, texto?: string) {
  const { startHour } = windowWithin(hours);
  return {
    enabled: true,
    sendTime: `${pad(startHour)}:00`,
    template: texto?.trim() || `Oi, {{nome}}! Passando para confirmar ${nounOf(niche)} amanhã às {{hora}}. Posso confirmar?`,
  };
}

const DAY = 24 * 60;

/** Cartão de retomada: 2º e 5º dia, 1 mensagem por envio, dentro do horário de atendimento. */
export function followUpParams(hours: unknown, texto?: string) {
  return {
    enabled: true,
    window: windowWithin(hours),
    noReply: {
      enabled: true,
      steps: [
        { delayMinutes: 2 * DAY, message: texto?.trim() || "Oi! Ficou alguma dúvida? Se quiser, é só me responder por aqui.", ai: false },
        { delayMinutes: 3 * DAY, message: "Oi! Essa é minha última mensagem por aqui. Se ainda fizer sentido, é só me chamar.", ai: false },
      ],
    },
  };
}

/** Rótulo curto para a conversa. */
export const AUTOMATIC_LABEL: Record<AutomaticKind, string> = { lembrete: "lembrete de consulta", retomada: "retomada de quem parou de responder" };
