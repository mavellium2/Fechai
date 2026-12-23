import { prisma } from "@/lib/prisma";
import type { BusinessHours, Weekday } from "@/modules/agent-profile/fields";
import { nicheOfTenant, valuesOf } from "@/modules/agent-profile/service";
import { parseScheduleConfig } from "@/modules/scheduling/config";
import { getWeeklyAvailability, minuteLabel } from "@/modules/scheduling/weekly-availability";
import { saveBusinessFacts } from "./service";
import type { BusinessFactsPatch } from "./types";

/** Índice 0 = domingo, como na grade semanal da agenda. */
const DAY_BY_INDEX: Weekday[] = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];

const BUSINESS_INFO_KEY = "business_info";
const SCHEDULE_KEY = "schedule_meeting";

export type MigrationReport = {
  tenantId: string;
  /** Campos que seriam (ou foram) preenchidos. Só os nomes, nunca os valores. */
  filled: string[];
  /** Campos que o Perfil já tinha e ficaram como estavam. */
  kept: string[];
  /** Quantidade de itens lidos do agente por campo. */
  counts: Record<string, number>;
  applied: boolean;
  errors: string[];
};

const strings = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((v): v is string => typeof v === "string").map((v) => v.replace(/\s+/g, " ").trim()).filter(Boolean))] : [];

/** Fatos guardados na config da ação `business_info` do agente. Valor inválido é ignorado. */
export function factsFromBusinessInfo(raw: unknown): BusinessFactsPatch {
  if (!raw || typeof raw !== "object") return {};
  const c = raw as Record<string, unknown>;
  const patch: BusinessFactsPatch = {};
  const address = typeof c.address === "string" ? c.address.replace(/\s+/g, " ").trim() : "";
  if (address.length >= 2) patch.address = address.slice(0, 300);
  const services = (Array.isArray(c.services) ? c.services : []).flatMap((item) => {
    const s = (item ?? {}) as Record<string, unknown>;
    const name = typeof s.name === "string" ? s.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    if (!name) return [];
    const cents = s.priceCents;
    return [typeof cents === "number" && Number.isInteger(cents) && cents >= 0 && cents <= 100_000_000 ? { name, priceCents: cents } : { name }];
  });
  if (services.length) patch.services = services.slice(0, 40);
  const payment = strings(c.payment).map((v) => v.slice(0, 120)).slice(0, 40);
  if (payment.length) patch.payment = payment;
  const insurances = strings(c.insurances).map((v) => v.slice(0, 120)).slice(0, 40);
  if (insurances.length) patch.insurances = insurances;
  return patch;
}

/** Expediente da agenda → horário da empresa: de quando abre a quando fecha em cada dia (pausas não entram). */
export function hoursFromSchedule(raw: unknown): BusinessHours {
  if (!raw || typeof raw !== "object") return {};
  const week = getWeeklyAvailability(parseScheduleConfig(raw));
  const hours: BusinessHours = {};
  week.forEach((ranges, index) => {
    if (!ranges.length) return;
    const open = Math.min(...ranges.map((r) => r.start));
    const close = Math.max(...ranges.map((r) => r.end));
    if (close <= open || close > 1439) return; // 24:00 não cabe em HH:MM
    hours[DAY_BY_INDEX[index]] = { open: minuteLabel(open), close: minuteLabel(close) };
  });
  return hours;
}

/**
 * Monta o Perfil da conta com o que o agente principal já tem. Só preenche campo
 * que o Perfil ainda não tem; nunca sobrescreve nem apaga nada do agente.
 */
export async function migrateAgentFactsToProfile(tenantId: string, opts: { dryRun?: boolean } = {}): Promise<MigrationReport> {
  const dryRun = opts.dryRun ?? true;
  const report: MigrationReport = { tenantId, filled: [], kept: [], counts: {}, applied: false, errors: [] };

  const agent = await prisma.agent.findFirst({
    where: { tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!agent) return report;

  const actions = await prisma.tenantAction.findMany({
    where: { tenantId, agentId: agent.id, key: { in: [BUSINESS_INFO_KEY, SCHEDULE_KEY] } },
    select: { key: true, config: true },
  });
  const config = (key: string) => actions.find((a) => a.key === key)?.config;

  const found: BusinessFactsPatch = { ...factsFromBusinessInfo(config(BUSINESS_INFO_KEY)) };
  const hours = hoursFromSchedule(config(SCHEDULE_KEY));
  if (Object.keys(hours).length) found.businessHours = hours;

  const [row, niche] = await Promise.all([prisma.agentProfile.findUnique({ where: { tenantId } }), nicheOfTenant(tenantId)]);
  const have = valuesOf(row, niche);
  const pending = row?.unconfirmed ?? [];
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(found) as (keyof BusinessFactsPatch)[]) {
    const value = found[key];
    report.counts[key] = Array.isArray(value) ? value.length : typeof value === "object" && value ? Object.keys(value).length : 1;
    // Confirmado (ou preenchido) no Perfil: fica como está.
    if (have[key] !== undefined && !pending.includes(key)) report.kept.push(key);
    else patch[key] = value;
  }
  report.filled = Object.keys(patch);
  if (dryRun || !report.filled.length) return report;

  const saved = await saveBusinessFacts(tenantId, patch as BusinessFactsPatch, "migracao");
  if (saved.ok) report.applied = true;
  else report.errors.push(saved.error);
  return report;
}
