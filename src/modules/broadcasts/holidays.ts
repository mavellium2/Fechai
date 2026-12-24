/**
 * Datas comemorativas dos Disparos: calendário, texto e horário. Sem prisma
 * aqui — a tela e o servidor usam as mesmas regras.
 */
import { dayKeyInZone, parseLocalDateTime, partsInZone, timeInZone, zonedTimeToUtc } from "@/lib/time";
import type { TemplateButton } from "@/modules/whatsapp/template-buttons";

export const HOLIDAY_TIMEZONE = "America/Sao_Paulo";
/** Sai à 00:00 e para às 18:00 do próprio dia (minutos locais). */
export const HOLIDAY_WINDOW = { start: 0, end: 18 * 60 } as const;
export const SIGNATURE_LIMIT = 60;
/** Custo estimado de cada mensagem de Marketing pela oficial, em centavos (R$ 0,3217). */
export const HOLIDAY_MESSAGE_COST_CENTS = 32.17;
/** Fim da faixa de envio escolhida: 18:00, ou 23:59 se o horário passar disso. */
const CHOSEN_WINDOW_END = 18 * 60;
const LAST_WINDOW_END = 24 * 60 - 1;
/** O toque marca o contato como "pediu para parar" (`inbound/block-button.ts`). */
export const HOLIDAY_BUTTONS: TemplateButton[] = [{ type: "QUICK_REPLY", text: "Parar mensagens" }];

export const HOLIDAYS = [
  {
    key: "natal",
    label: "Natal",
    month: 12,
    day: 25,
    template: "feliz_natal",
    greeting: "Feliz Natal! 🎄",
    text: "Que a sua noite seja cheia de paz, saúde e boas companhias. Obrigado por fazer parte da nossa história este ano.",
  },
  {
    key: "ano-novo",
    label: "Ano Novo",
    month: 1,
    day: 1,
    template: "feliz_ano_novo",
    greeting: "Feliz Ano Novo! 🎆",
    /** Dia e horário do disparo escolhidos pela clínica, no mês anterior à data. */
    send: { month: 12, days: [28, 29, 30, 31], defaultDay: 31, defaultTime: "16:00" },
    text: "Que o novo ano chegue com saúde, alegria e boas notícias. Obrigado por estar com a gente.",
  },
] as const;

export type Holiday = (typeof HOLIDAYS)[number];
type SendChoice = { month: number; days: readonly number[]; defaultDay: number; defaultTime: string };

/** Só as datas com dia e horário configuráveis têm opções de envio (hoje, Ano Novo). */
export function holidaySendChoice(holiday: Holiday): SendChoice | null {
  return "send" in holiday ? holiday.send : null;
}
export type HolidayKey = Holiday["key"];

export function findHoliday(key: unknown): Holiday | undefined {
  return HOLIDAYS.find((h) => h.key === key);
}

/** A próxima vez da data. No próprio dia, ainda vale até o fim da faixa de envio. */
export function nextHolidayDate(holiday: Holiday, now = new Date()): { year: number; startsAt: Date } {
  const { year } = partsInZone(now, HOLIDAY_TIMEZONE);
  const at = (y: number, minutes: number) =>
    zonedTimeToUtc(y, holiday.month, holiday.day, Math.floor(minutes / 60), minutes % 60, HOLIDAY_TIMEZONE);
  const target = now < at(year, HOLIDAY_WINDOW.end) ? year : year + 1;
  const choice = holidaySendChoice(holiday);
  if (!choice) return { year: target, startsAt: at(target, HOLIDAY_WINDOW.start) };
  // Ano Novo: o envio padrão é no fim de dezembro, no ano anterior ao da data.
  const [hour, minute] = choice.defaultTime.split(":").map(Number);
  return {
    year: target,
    startsAt: zonedTimeToUtc(target - 1, choice.month, choice.defaultDay, hour, minute, HOLIDAY_TIMEZONE),
  };
}

/** Fim da faixa (minutos) para um envio que começa em `startMinutes`. */
export function holidayWindowEnd(startMinutes: number): number {
  return startMinutes < CHOSEN_WINDOW_END ? CHOSEN_WINDOW_END : LAST_WINDOW_END;
}

export type HolidaySend = {
  scheduledAt: Date;
  windowStart: number;
  windowEnd: number;
};

/**
 * Dia e horário do disparo. Sem escolha, vale o padrão (Natal: 00:00 do dia;
 * Ano Novo: 31/12 às 16:00). Ano Novo aceita 28 a 31/12 e exige horário futuro.
 * A faixa de envio vai do horário escolhido até as 18:00, ou 23:59 se passar.
 */
export function resolveHolidaySend(
  holiday: Holiday,
  choice: { day?: unknown; time?: unknown } = {},
  now = new Date(),
): { ok: true; send: HolidaySend } | { ok: false; error: string } {
  const options = holidaySendChoice(holiday);
  const { year, startsAt } = nextHolidayDate(holiday, now);
  if (!options) {
    return { ok: true, send: { scheduledAt: startsAt, windowStart: HOLIDAY_WINDOW.start, windowEnd: HOLIDAY_WINDOW.end } };
  }
  const day = choice.day === undefined || choice.day === null ? options.defaultDay : choice.day;
  const time = choice.time === undefined || choice.time === null ? options.defaultTime : choice.time;
  if (typeof day !== "number" || !options.days.includes(day))
    return { ok: false, error: `Escolha um dia entre ${options.days[0]}/${options.month} e ${options.days.at(-1)}/${options.month}.` };
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    return { ok: false, error: "Horário inválido." };
  const dayKey = `${year - 1}-${String(options.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const scheduledAt = parseLocalDateTime(dayKey, time, HOLIDAY_TIMEZONE);
  if (!scheduledAt || dayKeyInZone(scheduledAt, HOLIDAY_TIMEZONE) !== dayKey || timeInZone(scheduledAt, HOLIDAY_TIMEZONE) !== time)
    return { ok: false, error: "Data ou horário inexistente." };
  if (scheduledAt <= now) return { ok: false, error: "Escolha um horário futuro para o envio." };
  const windowStart = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const windowEnd = holidayWindowEnd(windowStart);
  if (windowStart >= windowEnd) return { ok: false, error: "Escolha um horário até as 23:58." };
  return { ok: true, send: { scheduledAt, windowStart, windowEnd } };
}

/** Custo estimado do disparo, em centavos inteiros. */
export function holidayCostCents(contacts: number): number {
  return Math.round(contacts * HOLIDAY_MESSAGE_COST_CENTS);
}

/** Uma linha, sem chaves: `{{` viraria variável na Meta. */
export function cleanSignature(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/[{}]/g, "").replace(/\s+/g, " ").trim() : "";
}

export function holidayBody(holiday: Holiday, signature: string): string {
  return `${holiday.greeting}\n\n${holiday.text}\n\nUm abraço, ${signature}.`;
}

/**
 * Id previsível dos disparos de uma data: conta + data + ano + tentativa. É o
 * que impede dois cliques (ou duas pessoas) de criarem o mesmo envio.
 */
export function holidayCampaignPrefix(tenantId: string, holiday: Holiday, year: number): string {
  return `data-${holiday.key}-${year}-${tenantId}-`;
}
