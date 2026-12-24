import { parseScheduleConfig, type ScheduleConfig } from "@/modules/scheduling/config";
import { parseFollowUpConfig, type FollowUpConfig } from "@/modules/follow-up/config";
import { parseHandoffConfig, type HandoffConfig } from "@/modules/crm/handoff-config";
import { parseBirthdayReminderConfig, type BirthdayReminderConfig } from "@/modules/crm/birthday-config";
import { recoveryConfig, type RecoveryConfig } from "@/modules/crm/no-show-config";
import type { PersonaAnswers } from "@/modules/agent-engine/persona";

/** Remove referências literais ao nome da empresa de origem no texto. */
export function sanitizeBusinessText(
  text: string,
  sourceNames: string[],
  replacementName?: string,
): string {
  let out = text;
  const targets = [...new Set(sourceNames.map((n) => n.trim()).filter((n) => n.length >= 3))]
    .sort((a, b) => b.length - a.length);
  const replacement = replacementName?.trim() || "a empresa";
  for (const name of targets) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), replacement);
  }
  return out;
}

/** Sanitiza `handoff_human`: remove grupo privado do WhatsApp da empresa de origem. */
export function sanitizeHandoffConfigForClone(
  raw: unknown,
  sourceNames: string[],
  sanitizeNames: boolean,
): HandoffConfig {
  const parsed = parseHandoffConfig(raw);
  return {
    notifyGroup: false,
    groupId: null,
    groupName: null,
    groupReason: sanitizeNames ? sanitizeBusinessText(parsed.groupReason, sourceNames) : parsed.groupReason,
    whileWaiting: parsed.whileWaiting,
  };
}

/** Sanitiza `schedule_meeting`: remove endereço físico, feriados, aceites Clinicorp e templates Meta. */
export function sanitizeScheduleConfigForClone(
  raw: unknown,
  includeIntegrationPrefs: boolean,
  sourceNames: string[],
  sanitizeNames: boolean,
): ScheduleConfig {
  const parsed = parseScheduleConfig(raw);
  const cleanText = (value: string) => (sanitizeNames ? sanitizeBusinessText(value, sourceNames) : value);
  const reminders = includeIntegrationPrefs
    ? parsed.reminders.map((rule) => ({
        minutesBefore: rule.minutesBefore,
        ...(rule.sendTime ? { sendTime: rule.sendTime } : {}),
        template: cleanText(rule.template),
      }))
    : parsed.reminders.slice(0, 1).map((r) => ({ minutesBefore: r.minutesBefore, template: cleanText(r.template) }));

  return {
    ...(parsed.weeklyAvailability !== undefined ? { weeklyAvailability: parsed.weeklyAvailability } : {}),
    breaks: parsed.breaks,
    allowCancellation: parsed.allowCancellation,
    allowRescheduling: parsed.allowRescheduling,
    recognizeExisting: includeIntegrationPrefs ? parsed.recognizeExisting : true,
    durationMinutes: parsed.durationMinutes,
    durations: parsed.durations,
    timezone: parsed.timezone,
    workdays: parsed.workdays,
    startTime: parsed.startTime,
    endTime: parsed.endTime,
    location: "",
    minNoticeHours: parsed.minNoticeHours,
    blockedDates: [],
    reminderEnabled: includeIntegrationPrefs ? parsed.reminderEnabled : false,
    reminderAudience: includeIntegrationPrefs ? parsed.reminderAudience : "all",
    reminderTypes: includeIntegrationPrefs ? parsed.reminderTypes : [],
    clinicorpQrEnabled: false,
    clinicorpReminderCategoryIds: [],
    reminders,
  };
}

/** Sanitiza `follow_up`: copia apenas as esteiras explicitamente selecionadas. */
export function sanitizeFollowUpConfigForClone(
  raw: unknown,
  options: { noReply: boolean; declined: boolean; window: boolean },
  sourceNames: string[],
  sanitizeNames: boolean,
): FollowUpConfig {
  const parsed = parseFollowUpConfig(raw);
  const cleanSteps = (steps: FollowUpConfig["noReply"]["steps"]) =>
    steps.map((step) => ({
      ...step,
      message: sanitizeNames ? sanitizeBusinessText(step.message, sourceNames) : step.message,
    }));

  return {
    noReply: options.noReply
      ? { enabled: parsed.noReply.enabled, steps: cleanSteps(parsed.noReply.steps) }
      : { enabled: false, steps: [] },
    declined: options.declined
      ? { enabled: parsed.declined.enabled, steps: cleanSteps(parsed.declined.steps) }
      : { enabled: false, steps: [] },
    window: options.window ? parsed.window : { startHour: 6, endHour: 22 },
  };
}

/** Sanitiza automação de aniversário: sempre desligada, sem template Meta nem oferta comercial específica. */
export function sanitizeBirthdayConfigForClone(
  raw: unknown,
  sourceNames: string[],
  sanitizeNames: boolean,
): BirthdayReminderConfig {
  const parsed = parseBirthdayReminderConfig(raw);
  const stripped = parsed.text.replaceAll("{{desconto}}", "").replace(/\s{2,}/g, " ").trim() || parsed.text;
  return {
    enabled: false,
    dayOffset: parsed.dayOffset,
    sendTime: parsed.sendTime,
    discount: "",
    text: sanitizeNames ? sanitizeBusinessText(stripped, sourceNames) : stripped,
    metaTemplate: null,
    metaConsentConfirmed: false,
    metaParameters: [],
  };
}

/** Sanitiza recuperação de falta: sempre desligada, sem template Meta nem data histórica. */
export function sanitizeNoShowConfigForClone(
  raw: unknown,
  sourceNames: string[],
  sanitizeNames: boolean,
): RecoveryConfig {
  const parsed = recoveryConfig(raw);
  return {
    enabled: false,
    hours: parsed.hours,
    ask: parsed.ask,
    offer: parsed.offer,
    text: sanitizeNames ? sanitizeBusinessText(parsed.text, sourceNames) : parsed.text,
    channel: {
      enabled: false,
      dayOffset: 0,
      sendTime: "09:00",
      discount: "",
      text: "Contato após falta",
      metaTemplate: null,
      metaConsentConfirmed: false,
      metaParameters: [],
    },
  };
}

/** Extrai respostas de persona do JSON salvo com fallback seguro. */
export function parsePersonaDraftSafe(raw: unknown): PersonaAnswers {
  const src = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const str = (key: string) => (typeof src[key] === "string" ? src[key].trim() : "");
  return {
    agentName: str("agentName"),
    businessName: str("businessName"),
    sector: str("sector"),
    tone: str("tone"),
    writingStyle: str("writingStyle"),
    offer: str("offer"),
    avoid: str("avoid"),
    objective: str("objective"),
  };
}

/** Quebra `personaDraft.avoid` em regras individuais limpas. */
export function splitPersonaRules(avoid: string): string[] {
  return avoid.split("\n").map((line) => line.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);
}
