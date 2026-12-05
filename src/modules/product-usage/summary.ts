import { partsInZone } from "@/modules/scheduling/time";
import { AREA_LABELS, isArea } from "./areas";

/** Contas do uso do Fechai pela equipe do cliente. Puro. */

export const USAGE_TIME_ZONE = "America/Sao_Paulo";
export const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

/** `visit` = abriu uma tela; `action` = fez algo (mensagem, mudança, entrada). */
export type UsageEvent = { userId: string; at: Date; kind: "visit" | "action"; label: string; count: number };

const ranked = (totals: Map<string, number>) => [...totals].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));
const add = <K>(map: Map<K, number>, key: K, count: number) => map.set(key, (map.get(key) ?? 0) + count);

export function summarize(events: UsageEvent[]) {
  const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const areas = new Map<string, number>();
  const actions = new Map<string, number>();
  const days = new Set<string>();
  for (const event of events) {
    const at = partsInZone(event.at, USAGE_TIME_ZONE);
    heat[at.weekday]![at.hour]! += event.count;
    days.add(`${at.year}-${at.month}-${at.day}`);
    if (event.kind === "visit") add(areas, isArea(event.label) ? AREA_LABELS[event.label] : event.label, event.count);
    else add(actions, event.label, event.count);
  }
  const weekdayTotals = heat.map((hours) => hours.reduce((sum, count) => sum + count, 0));
  const hourTotals = Array.from({ length: 24 }, (_, hour) => heat.reduce((sum, hours) => sum + hours[hour]!, 0));
  const peak = (totals: number[]) => (Math.max(...totals) > 0 ? totals.indexOf(Math.max(...totals)) : null);
  return {
    total: weekdayTotals.reduce((sum, count) => sum + count, 0),
    activeDays: days.size,
    heat,
    peakWeekday: peak(weekdayTotals),
    peakHour: peak(hourTotals),
    areas: ranked(areas),
    actions: ranked(actions),
  };
}

export function byPerson(events: UsageEvent[], people: { id: string; name: string; lastSeenAt: Date | null }[]) {
  return people.map((person) => {
    const mine = events.filter((event) => event.userId === person.id);
    const usage = summarize(mine);
    return {
      ...person,
      total: usage.total,
      activeDays: usage.activeDays,
      peakWeekday: usage.peakWeekday,
      peakHour: usage.peakHour,
      favorite: usage.areas[0]?.label ?? usage.actions[0]?.label ?? null,
    };
  }).sort((a, b) => b.total - a.total || (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0));
}

export type AttentionInput = {
  now: Date;
  logins: number;
  lastSeenAt: Date | null;
  whatsappConnected: boolean;
  trialEndsAt: Date | null;
  openQuestions: number;
  leads: number;
  previousLeads: number | null;
};

/** Sinais que pedem um contato nosso. */
export function attentionPoints(input: AttentionInput): string[] {
  const days = (date: Date) => Math.floor((input.now.getTime() - date.getTime()) / 86_400_000);
  const points: string[] = [];
  if (!input.logins) points.push("Ninguém da clínica tem login no Fechai.");
  else if (!input.lastSeenAt) points.push("Ninguém da equipe acessou ainda.");
  else if (days(input.lastSeenAt) >= 7) points.push(`Ninguém da equipe acessa há ${days(input.lastSeenAt)} dias.`);
  if (!input.whatsappConnected) points.push("Nenhum WhatsApp conectado.");
  if (input.trialEndsAt) {
    const left = -days(input.trialEndsAt);
    if (input.trialEndsAt <= input.now) points.push("O período de teste terminou.");
    else if (left <= 3) points.push("O período de teste termina em poucos dias.");
  }
  if (input.openQuestions) points.push(`${input.openQuestions} ${input.openQuestions === 1 ? "pergunta sem resposta" : "perguntas sem resposta"} no agente.`);
  if (input.previousLeads && input.leads < input.previousLeads * 0.7) {
    points.push(`Leads novos caíram de ${input.previousLeads} para ${input.leads} em relação ao período anterior.`);
  }
  return points;
}
