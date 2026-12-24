/**
 * Frase de data comemorativa acrescentada à resposta do agente. Regra pura,
 * sem IA e sem prisma: na dúvida, a frase não entra.
 */
import { partsInZone, zonedTimeToUtc } from "@/lib/time";
import { HOLIDAY_TIMEZONE, type Holiday } from "@/modules/broadcasts/holidays";

/** A frase do Ano Novo começa a valer em 28/12, 00:00 (America/Sao_Paulo). */
export const HOLIDAY_SEASON_START = { month: 12, day: 28 } as const;

export function holidayPhrase(holiday: Holiday): string {
  return `${holiday.greeting} ${holiday.text}`;
}

export type PhraseFacts = {
  userMessage: string;
  priorAssistantReplies: number;
  appointmentConfirmedThisTurn: boolean;
  toolsUsed: string[];
  humanHandling: boolean;
  needsHuman: boolean;
  optedOut: boolean;
  stopRequested: boolean;
};

function normalize(text: string): string {
  return ` ${text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
}

const has = (text: string, terms: readonly string[]) => terms.some((t) => text.includes(` ${t} `));
const hasPrefix = (text: string, prefixes: readonly string[]) => prefixes.some((p) => text.includes(` ${p}`));

const THANKS = [
  "obrigado", "obrigada", "obrigadao", "obg", "brigado", "brigada", "valeu", "agradeco", "grato", "grata",
  "tchau", "ate mais", "ate logo", "ate breve", "ate amanha", "fui", "abracos", "abraco", "flw",
] as const;

const NEGATIVE_WORDS = [
  "dor", "dores", "doi", "doendo", "dolorido", "sangra", "febre", "urgente", "urgencia", "emergencia",
  "problema", "reclamacao", "reclamar", "absurdo", "pessimo", "pessima", "horrivel", "decepcionado",
  "decepcionada", "insatisfeito", "insatisfeita", "erro", "errado", "errada", "demora", "demorou",
  "processo", "procon", "advogado", "nao gostei", "cancelar", "cancela", "desisti", "ruim",
] as const;
const NEGATIVE_PREFIXES = ["sintoma", "inchad", "inflam", "infecc", "machuc", "incomod", "reclam", "irritad", "revoltad", "sofr"] as const;

const STOP_WORDS = ["parar", "pare", "para de", "chega", "nao quero receber", "nao me chame", "sair da lista", "descadastrar", "spam"] as const;

const BLOCKING_TOOLS = /handoff|transfer|reschedule/i;

export function shouldAddHolidayPhrase(f: PhraseFacts): boolean {
  if (f.priorAssistantReplies <= 0) return false;
  if (f.humanHandling || f.needsHuman || f.optedOut || f.stopRequested) return false;
  if (f.toolsUsed.some((t) => BLOCKING_TOOLS.test(t))) return false;
  const text = normalize(f.userMessage);
  if (has(text, NEGATIVE_WORDS) || hasPrefix(text, NEGATIVE_PREFIXES) || has(text, STOP_WORDS)) return false;
  return f.appointmentConfirmedThisTurn || has(text, THANKS);
}

/** De 28/12 00:00 (São Paulo) até o disparo final (`endsAt`), inclusive. */
export function inHolidaySeason(now: Date, endsAt: Date): boolean {
  const { year, month } = partsInZone(now, HOLIDAY_TIMEZONE);
  const seasonYear = month === 12 ? year : year - 1;
  const start = zonedTimeToUtc(seasonYear, HOLIDAY_SEASON_START.month, HOLIDAY_SEASON_START.day, 0, 0, HOLIDAY_TIMEZONE);
  return now >= start && now <= endsAt;
}
