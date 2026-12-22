import { z } from "zod";
import {
  MAX_BLOCKED_DATES,
  MAX_DURATIONS,
  MAX_DURATION_MINUTES,
  MAX_REMINDER_MINUTES,
  MIN_DURATION_MINUTES,
  formatReminderLead,
  isCalendarDate,
  isScheduleTime,
  isScheduleTimezone,
  validateDurations,
  validateReminders,
  validateScheduleBreaks,
} from "@/modules/scheduling/config";
import { parseWeeklyAvailability, validateWeeklyAvailability, type WeeklyAvailability } from "@/modules/scheduling/weekly-availability";

/** Leitura e validação do formulário de agendamento. Puro: sem banco e sem sessão. */

type Refused = { ok: false; error: string };

const scheduleConfigSchema = z.object({
  durationMinutes: z.coerce.number().int().min(MIN_DURATION_MINUTES).max(MAX_DURATION_MINUTES),
  timezone: z.string().trim().refine(isScheduleTimezone, "Fuso horário inválido"),
  startTime: z.string().refine(isScheduleTime, "Horário inválido"),
  endTime: z.string().refine(isScheduleTime, "Horário inválido"),
  location: z.string().trim().max(200).default(""),
  minNoticeHours: z.coerce.number().int().min(0).max(168),
  allowCancellation: z.enum(["true", "false"]).transform((v) => v === "true"),
  allowRescheduling: z.enum(["true", "false"]).transform((v) => v === "true"),
  recognizeExisting: z.enum(["true", "false"]).transform((v) => v === "true"),
  breaks: z.array(z.object({
    label: z.string().trim().max(60),
    startTime: z.string().refine(isScheduleTime, "Início da pausa inválido"),
    endTime: z.string().refine(isScheduleTime, "Fim da pausa inválido"),
  })).max(12, "Cadastre no máximo 12 pausas."),
  durations: z.array(z.object({
    label: z.string().trim().min(1, "Toda variação precisa de um nome.").max(60),
    // `null`/`""` chega de um campo em branco — inclusive dos tipos trazidos do
    // Clinicorp, que vêm sem duração. Recusado com o nome do tipo na mensagem
    // (no `superRefine` abaixo), porque `z.coerce.number()` transformaria o
    // vazio em 0 e a pessoa leria só "a duração vai de 5 a 480".
    minutes: z.number().int()
      .min(MIN_DURATION_MINUTES, `A duração de cada variação vai de ${MIN_DURATION_MINUTES} a ${MAX_DURATION_MINUTES} minutos.`)
      .max(MAX_DURATION_MINUTES, `A duração de cada variação vai de ${MIN_DURATION_MINUTES} a ${MAX_DURATION_MINUTES} minutos.`)
      .nullable(),
  })).max(MAX_DURATIONS, `Cadastre no máximo ${MAX_DURATIONS} variações de duração.`),
  reminderEnabled: z.enum(["true", "false"]).transform((v) => v === "true"),
  reminderAudience: z.enum(["all", "selected_types"]),
  reminderTypes: z.array(z.string().trim().min(1).max(60, "O nome do tipo deve ter até 60 caracteres.")),
  // Sem `.max()` de quantidade: quantos lembretes o paciente aguenta é decisão
  // de quem conhece a própria base. A tela avisa a partir de
  // `REMINDER_COUNT_WARNING` (e interrompe com um popup ao passar disso), mas
  // não impede — ver `ReminderList`.
  reminders: z.array(z.object({
    minutesBefore: z.coerce.number().int()
      .min(1, "A antecedência mínima de um lembrete é 1 minuto.")
      .max(MAX_REMINDER_MINUTES, `A antecedência máxima de um lembrete é ${formatReminderLead(MAX_REMINDER_MINUTES)}.`),
    template: z.string().trim().max(500),
    sendTime: z.string().optional(),
  })),
  // Datas bloqueadas (feriado, recesso). Data inválida é recusada em vez de
  // descartada em silêncio: a pessoa digitou aquele dia esperando fechar, e
  // sumir com a linha faria o agente atender num dia que ela achou bloqueado.
  blockedDates: z.array(z.object({
    date: z.string().refine(isCalendarDate, "Data inválida."),
    label: z.string().trim().max(60),
  })).max(MAX_BLOCKED_DATES, `São no máximo ${MAX_BLOCKED_DATES} datas bloqueadas.`),
}).superRefine((data, ctx) => {
  // Variação sem duração: acontece sempre que os tipos vêm do Clinicorp, que
  // não informa quanto tempo cada um leva. A mensagem nomeia o tipo porque
  // podem ser oito linhas na tela e "preencha a duração" não diria qual.
  const blank = data.durations.find((d) => d.minutes === null);
  if (blank) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["durations"],
      message: `Preencha a duração de "${blank.label.trim()}" em minutos.`,
    });
  }

  // Lembrete ligado sem texto mandaria mensagem em branco para o paciente, e
  // dois no mesmo instante chegariam como duas mensagens coladas. As duas
  // checagens vêm no `superRefine` (e não num `transform` que desligaria o
  // lembrete sozinho) pelo mesmo motivo de `notifyGroup` sem `groupId`: a tela
  // diria "salvo" com a opção silenciosamente desligada.
  if (!data.reminderEnabled) return;
  if (data.reminderAudience === "selected_types" && data.reminderTypes.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reminderTypes"], message: "Escolha pelo menos um tipo de consulta para receber lembretes." });
  }
  const error = validateReminders(data.reminders);
  if (error) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reminders"], message: error });
  }
});

export type ScheduleFormData = z.infer<typeof scheduleConfigSchema>;

const JSON_FIELDS = [
  ["breaks", "Pausas inválidas. Confira os intervalos."],
  ["durations", "Variações de duração inválidas. Confira os tempos."],
  ["reminders", "Lembretes inválidos. Confira as antecedências."],
  ["blockedDates", "Datas bloqueadas inválidas. Confira os dias."],
] as const;

type ScheduleLists = { weeklyAvailability?: WeeklyAvailability; lists: Record<string, unknown> };

/** Os campos que chegam como JSON. Para no primeiro inválido, na ordem da tela. */
export function readScheduleLists(formData: FormData): ({ ok: true } & ScheduleLists) | Refused {
  let weeklyAvailability: WeeklyAvailability | undefined;
  if (formData.has("weeklyAvailability")) {
    try {
      const raw = JSON.parse(String(formData.get("weeklyAvailability")));
      const error = validateWeeklyAvailability(raw);
      if (error) return { ok: false, error };
      weeklyAvailability = parseWeeklyAvailability(raw);
    } catch {
      return { ok: false, error: "Grade de horários inválida. Confira os períodos." };
    }
  }
  const lists: Record<string, unknown> = {};
  for (const [name, error] of JSON_FIELDS) {
    try {
      lists[name] = JSON.parse(String(formData.get(name) ?? "[]"));
    } catch {
      return { ok: false, error };
    }
  }
  return { ok: true, weeklyAvailability, lists };
}

type Audience = { reminderAudience: unknown; reminderTypes: unknown };

/** Formulário aberto antes de existir o público dos lembretes não traz nenhum dos dois campos. */
export const hasReminderAudience = (formData: FormData) => formData.has("reminderAudience") || formData.has("reminderTypes");

export function readReminderAudience(formData: FormData): ({ ok: true } & Audience) | Refused {
  try {
    return { ok: true, reminderAudience: formData.get("reminderAudience"), reminderTypes: JSON.parse(String(formData.get("reminderTypes") ?? "null")) };
  } catch {
    return { ok: false, error: "Tipos de consulta inválidos. Confira quem recebe os lembretes." };
  }
}

/** Valida o conjunto e devolve os dias e as durações já prontos para gravar. */
export function parseScheduleForm(formData: FormData, { weeklyAvailability, lists }: ScheduleLists, audience: Audience):
  { ok: true; data: ScheduleFormData; workdays: number[]; durations: { label: string; minutes: number }[] } | Refused {
  const parsed = scheduleConfigSchema.safeParse({
    ...Object.fromEntries(formData), ...lists,
    reminderAudience: audience.reminderAudience, reminderTypes: audience.reminderTypes,
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };

  // Checkboxes: `getAll` porque um <input name="workdays"> por dia marcado.
  const workdays = weeklyAvailability ? weeklyAvailability.flatMap((ranges, day) => ranges.length ? [day] : []) : formData
    .getAll("workdays")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  if (weeklyAvailability === undefined && workdays.length === 0) {
    return { ok: false, error: "Escolha pelo menos um dia de atendimento." };
  }

  const [startH, startM] = parsed.data.startTime.split(":").map(Number);
  const [endH, endM] = parsed.data.endTime.split(":").map(Number);
  if (startH * 60 + startM >= endH * 60 + endM) {
    return { ok: false, error: "O fim do expediente precisa ser depois do início." };
  }
  const breakError = validateScheduleBreaks(parsed.data);
  if (breakError) return { ok: false, error: breakError };
  // O `superRefine` já recusou minuto em branco; este filtro é o que convence
  // o tipo (e garante que um `null` que escape nunca vire duração 0 no banco).
  const durations = parsed.data.durations.filter(
    (d): d is { label: string; minutes: number } => d.minutes !== null,
  );
  // Nome repetido o Zod não pega: são duas linhas válidas isoladamente.
  const durationError = validateDurations(durations);
  if (durationError) return { ok: false, error: durationError };
  return { ok: true, data: parsed.data, workdays, durations };
}
