import { z } from "zod";
import { getAgentOwned } from "@/modules/agents/manage";
import { setActionEnabledCore } from "@/modules/agents/agent-settings";
import { prisma } from "@/lib/prisma";
import { WEEKDAYS, type BusinessHours } from "@/modules/agent-profile/fields";
import { agentsReadingProfile, getBusinessFacts, saveBusinessFacts } from "@/modules/business-profile/service";
import { recordChange } from "@/modules/audit/log";
import { MAX_DURATION_MINUTES, MIN_DURATION_MINUTES } from "@/modules/scheduling/config";
import { getScheduleConfig, saveScheduleConfig } from "@/modules/scheduling/repository";
import {
  getWeeklyAvailability,
  mergeRanges,
  minuteLabel,
  validateWeeklyAvailability,
  type WeeklyAvailability,
} from "@/modules/scheduling/weekly-availability";
import type { Capability, Json } from "../types";
import { asObject, assertOk, assistantMeta } from "./shared";

/** Dias na ordem da grade da agenda (domingo = 0). */
export const DAY_KEYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"] as const;
const DAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const timeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Use o formato HH:MM.");
const rangeSchema = z.object({ open: timeSchema, close: timeSchema }).strict();
/** Lista vazia = fechado. Mais de um período no dia = pausa (ex.: almoço). */
const daySchema = z.array(rangeSchema).max(4);

const paramsSchema = z
  .object({
    hours: z
      .object(Object.fromEntries(DAY_KEYS.map((k) => [k, daySchema.optional()])) as Record<(typeof DAY_KEYS)[number], z.ZodOptional<typeof daySchema>>)
      .strict()
      .describe("Expediente por dia da semana (seg, ter, qua, qui, sex, sab, dom). Só os dias que mudam; [] fecha o dia."),
    durationMinutes: z.number().int().min(MIN_DURATION_MINUTES).max(MAX_DURATION_MINUTES).describe("Duração padrão de cada horário, em minutos."),
    minNoticeHours: z.number().int().min(0).max(168).describe("Antecedência mínima, em horas, para o agente marcar."),
    enabled: z.boolean().describe("Liga ou desliga o agendamento pelo agente."),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, { message: "Informe o que mudar na agenda." });
type Params = z.infer<typeof paramsSchema>;

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const label = (minute: number) => (minute === 1440 ? "24:00" : minuteLabel(minute));

type DayState = { open: string; close: string }[];

function hoursState(week: WeeklyAvailability): { [key: string]: Json } {
  return Object.fromEntries(DAY_KEYS.map((key, day) => [key, week[day]!.map((r) => ({ open: label(r.start), close: label(r.end) }))]));
}

/** Estado em grade da agenda, validando como a tela (`validateWeeklyAvailability`). */
export function weekFromState(hours: Json): WeeklyAvailability {
  const source = asObject(hours);
  const week: WeeklyAvailability = DAY_KEYS.map((key) => {
    const ranges = (Array.isArray(source[key]) ? (source[key] as unknown as DayState) : []).map((r) => ({ start: toMinutes(r.open), end: toMinutes(r.close) }));
    return mergeRanges(ranges);
  });
  const error = validateWeeklyAvailability(week);
  if (error) throw new Error(error);
  return week;
}

/** Dia da grade da agenda (domingo = 0) -> chave do horário da empresa. */
const PROFILE_DAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"] as const;

/**
 * Horário da empresa tem uma faixa por dia (sem pausa): é o envelope da grade
 * (do primeiro início ao último fim). 24:00 vira 23:59, o limite do formato.
 */
export function envelopeOf(week: WeeklyAvailability): BusinessHours {
  const hours: BusinessHours = {};
  week.forEach((ranges, day) => {
    if (!ranges.length) return;
    const start = Math.min(...ranges.map((r) => r.start));
    const end = Math.min(1439, Math.max(...ranges.map((r) => r.end)));
    hours[PROFILE_DAY[day]!] = { open: minuteLabel(start), close: minuteLabel(end) };
  });
  return hours;
}

/** Mesma chave de comparação para qualquer origem (ordem fixa dos dias). */
const hoursKey = (hours: BusinessHours) => JSON.stringify(WEEKDAYS.map(({ value }) => hours[value] ?? null));

/**
 * Horário mostrado pela função. O Perfil manda; se o expediente da agenda do agente
 * é o mesmo (a menos de pausas), a grade do agente é mostrada, porque guarda as pausas.
 */
function resolveHours(week: WeeklyAvailability, profile: BusinessHours): { [key: string]: Json } {
  if (!Object.keys(profile).length || hoursKey(envelopeOf(week)) === hoursKey(profile)) return hoursState(week);
  return Object.fromEntries(DAY_KEYS.map((key) => [key, profile[key] ? [{ open: profile[key]!.open, close: profile[key]!.close }] : []]));
}

async function readEnabled(tenantId: string, agentId: string): Promise<boolean> {
  const action = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId, key: "schedule_meeting" } },
    select: { enabled: true },
  });
  return action?.enabled === true;
}

export const scheduleCapability: Capability<Params> = {
  key: "schedule",
  label: "Agenda e expediente",
  description:
    "Define os dias e horários em que o agente marca (por dia da semana, com pausa se precisar), a duração de cada horário e a antecedência mínima. Também liga ou desliga o agendamento pelo agente.",
  scope: "account",
  // Só o horário é da empresa; duração, antecedência e liga/desliga são do agente.
  impact: async (tenantId, before, after) =>
    JSON.stringify(asObject(before).hours ?? null) === JSON.stringify(asObject(after).hours ?? null) ? [] : agentsReadingProfile(tenantId),
  limits: [
    "Não liga nem muda lembretes e confirmações enviados aos contatos.",
    "Não cadastra feriados, recessos nem tipos de atendimento com duração própria: isso é na tela de agenda.",
    "Ligar o agendamento conta no limite de ações do plano.",
  ],
  screen: (agentId) => `/agentes/${agentId}`,
  schema: paramsSchema,
  permission: "agentes:configurar",
  async requires(tenantId, agentId) {
    return (await getAgentOwned(tenantId, agentId)) ? null : "Agente não encontrado.";
  },
  async read(tenantId, agentId) {
    const agent = await getAgentOwned(tenantId, agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const [config, enabled, facts] = await Promise.all([getScheduleConfig(agentId, tenantId), readEnabled(tenantId, agentId), getBusinessFacts(tenantId)]);
    return {
      enabled,
      hours: resolveHours(getWeeklyAvailability(config), facts.businessHours),
      durationMinutes: config.durationMinutes,
      minNoticeHours: config.minNoticeHours,
    };
  },
  preview(current, params) {
    const base = asObject(current);
    const { hours, ...rest } = params;
    return { ...base, ...rest, ...(hours ? { hours: { ...asObject(base.hours), ...hours } } : {}) } as Json;
  },
  async write(actor, state) {
    const next = asObject(state);
    const agent = await getAgentOwned(actor.tenantId, actor.agentId);
    if (!agent) throw new Error("Agente não encontrado.");
    const week = weekFromState(next.hours ?? {});
    const duration = z.number().int().min(MIN_DURATION_MINUTES).max(MAX_DURATION_MINUTES).safeParse(next.durationMinutes);
    const notice = z.number().int().min(0).max(168).safeParse(next.minNoticeHours);
    if (!duration.success) throw new Error(`A duração vai de ${MIN_DURATION_MINUTES} a ${MAX_DURATION_MINUTES} minutos.`);
    if (!notice.success) throw new Error("A antecedência vai de 0 a 168 horas.");

    // O horário da empresa vai para o Perfil (vale para todos os agentes); a grade abaixo é só a agenda deste agente.
    const envelope = envelopeOf(week);
    const profileHours = (await getBusinessFacts(actor.tenantId)).businessHours;
    if (hoursKey(envelope) !== hoursKey(profileHours)) {
      if (!Object.keys(envelope).length) throw new Error("O horário da empresa precisa ter pelo menos um dia aberto.");
      const saved = await saveBusinessFacts(actor.tenantId, { businessHours: envelope }, "assistente");
      if (!saved.ok) throw new Error(saved.error);
    }

    const before = await getScheduleConfig(agent.id, actor.tenantId);
    const open = week.flat();
    const config = {
      ...before,
      weeklyAvailability: week,
      // A grade já traz as pausas, como a tela grava.
      breaks: [],
      workdays: week.flatMap((ranges, day) => (ranges.length ? [day] : [])),
      ...(open.length ? { startTime: minuteLabel(Math.min(...open.map((r) => r.start))), endTime: minuteLabel(Math.min(1439, Math.max(...open.map((r) => r.end)))) } : {}),
      durationMinutes: duration.data,
      minNoticeHours: notice.data,
    };
    const meta = assistantMeta(actor.userId, "schedule");
    if (JSON.stringify(before) !== JSON.stringify({ ...before, ...config })) {
      await saveScheduleConfig(actor.tenantId, agent.id, config);
      await recordChange({
        event: "agent.updated",
        target: { type: "Agent", id: agent.id, label: agent.name },
        before: { schedule: { weeklyAvailability: before.weeklyAvailability, durationMinutes: before.durationMinutes, minNoticeHours: before.minNoticeHours } },
        after: { schedule: { weeklyAvailability: week, durationMinutes: duration.data, minNoticeHours: notice.data } },
        meta,
        tenantId: actor.tenantId,
      });
    }
    if (typeof next.enabled === "boolean" && next.enabled !== (await readEnabled(actor.tenantId, agent.id))) {
      assertOk(await setActionEnabledCore(actor.tenantId, agent, "schedule_meeting", next.enabled, meta));
    }
  },
  summarize(before, after) {
    const b = asObject(before);
    const a = asObject(after);
    const parts: string[] = [];
    const bh = asObject(b.hours ?? {});
    const ah = asObject(a.hours ?? {});
    const days = DAY_KEYS.flatMap((key, i) => {
      if (JSON.stringify(bh[key] ?? []) === JSON.stringify(ah[key] ?? [])) return [];
      const ranges = (ah[key] as unknown as DayState | undefined) ?? [];
      return [`${DAY_NAMES[i]} ${ranges.length ? ranges.map((r) => `${r.open}–${r.close}`).join(" e ") : "fechado"}`];
    });
    if (days.length) parts.push(days.join(", "));
    if (b.durationMinutes !== a.durationMinutes) parts.push(`cada horário dura ${a.durationMinutes} min`);
    if (b.minNoticeHours !== a.minNoticeHours) parts.push(`antecedência mínima de ${a.minNoticeHours}h`);
    if (b.enabled !== a.enabled) parts.push(a.enabled ? "liga o agendamento pelo agente" : "desliga o agendamento pelo agente");
    return parts.length ? `Agenda: ${parts.join("; ")}` : "Agenda sem mudança";
  },
};
