/**
 * Textos e contas da tela de datas comemorativas que não dependem de tela:
 * horário marcado, custo e tempo do envio, e o estado do cartão em palavras da
 * clínica. Puro: sem banco e sem relógio.
 */
import { dayKeyInZone, timeInZone } from "@/lib/time";
import { formatBRL } from "@/lib/format";
import { templateStatusLabel } from "@/modules/whatsapp/template-draft";
import { BROADCAST_PER_MINUTE, durationLabel } from "./estimate";
import { HOLIDAY_MESSAGE_COST_CENTS, HOLIDAY_TIMEZONE, holidayCostCents } from "./holidays";

/** "25/12 às 00:00", no fuso de Brasília. */
export function scheduleLabel(at: Date): string {
  const [, month, day] = dayKeyInZone(at, HOLIDAY_TIMEZONE).split("-");
  return `${day}/${month} às ${timeInZone(at, HOLIDAY_TIMEZONE)}`;
}

/** "R$ 0,3217" (a mensagem custa fração de centavo, então não usa formatBRL). */
export function messageCostLabel(): string {
  return `R$ ${(HOLIDAY_MESSAGE_COST_CENTS / 100).toFixed(4).replace(".", ",")}`;
}

/** Total estimado para `contacts` mensagens entregues. */
export function totalCostLabel(contacts: number): string {
  return formatBRL(holidayCostCents(contacts));
}

/** Tempo para enviar `contacts` mensagens, no ritmo do worker. */
export function sendDurationLabel(contacts: number): string {
  return durationLabel(Math.max(1, Math.ceil(contacts / BROADCAST_PER_MINUTE)));
}

export type HolidayStateTone = "success" | "warn" | "danger" | "neutral";
export type HolidayState = { badge: string; tone: HolidayStateTone; headline: string; template: { label: string; tone: HolidayStateTone } | null };

/** Estado do cartão: nada agendado, agendado, pausado ou concluído. */
export function holidayState(
  campaigns: { status: string; scheduledAt: Date | null }[],
  templateStatus: string | null,
): HolidayState {
  if (!campaigns.length) return { badge: "Não agendada", tone: "neutral", headline: "Nenhuma mensagem agendada.", template: null };
  const first = campaigns.map((c) => c.scheduledAt).filter((d): d is Date => Boolean(d)).sort((a, b) => a.getTime() - b.getTime())[0];
  const when = first ? scheduleLabel(first) : null;
  if (campaigns.every((c) => c.status === "completed"))
    return { badge: "Concluída", tone: "success", headline: "Envio concluído.", template: null };
  const template = templateStatus ? templateModel(templateStatus) : null;
  if (campaigns.some((c) => c.status === "paused"))
    return { badge: "Pausada", tone: "warn", headline: "Envio pausado: ninguém recebe até você retomar.", template };
  return { badge: "Agendada", tone: "success", headline: when ? `Agendada para ${when}.` : "Agendada.", template };
}

/** Situação do modelo na Meta em linguagem simples. */
function templateModel(status: string): { label: string; tone: HolidayStateTone } {
  const base = templateStatusLabel(status);
  switch (status) {
    case "APPROVED":
      return { label: "Aprovado", tone: "success" };
    case "PENDING":
    case "IN_APPEAL":
      return { label: "Aguardando aprovação da Meta", tone: "warn" };
    case "REJECTED":
      return { label: "Recusado — o envio fica pausado", tone: "danger" };
    case "PAUSED":
    case "DISABLED":
      return { label: `${base.label} pela Meta — o envio fica pausado`, tone: base.tone };
    default:
      return base;
  }
}
