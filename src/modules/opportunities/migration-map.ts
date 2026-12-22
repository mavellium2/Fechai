import type { CrmStageKind, LossReason } from "@prisma/client";
import { IDLE_LOSS_KEY } from "@/modules/lead-insights/categories";

/**
 * Regras puras da migração do CRM atual para o funil "Primeira avaliação"
 * (spec, seção 7; decisões no plano, seção 4).
 */

export type TargetColumn =
  | "new_interest" | "with_ai" | "waiting_team" | "with_team" | "scheduled" | "no_show" | "attended" | "starting_treatment" | "resume_later";

const BY_KIND: Record<CrmStageKind, TargetColumn> = {
  new: "new_interest",
  ai: "with_ai",
  waiting_human: "waiting_team",
  human: "with_team",
  scheduled: "scheduled",
  attended: "attended",
  won: "starting_treatment",
  lost: "resume_later",
};

/** Triagem "não é cliente em potencial" só vale para quem não avançou depois dela. */
const ADVANCED: readonly CrmStageKind[] = ["scheduled", "attended", "won"];

export function outsideProfile(kind: CrmStageKind | null, disqualified: boolean): boolean {
  return disqualified && !(kind && ADVANCED.includes(kind));
}

export function targetColumn(kind: CrmStageKind, missedLast: boolean): TargetColumn {
  return kind === "scheduled" && missedLast ? "no_show" : BY_KIND[kind];
}

type Visit = { status: string; attendance: string; startsAt: Date };

/** Faltou na última consulta que já passou e não tem outra marcada. */
export function missedLastVisit(visits: readonly Visit[], now: Date): boolean {
  const live = visits.filter((visit) => visit.status !== "canceled");
  if (live.some((visit) => visit.startsAt > now)) return false;
  const last = live.reduce<Visit | null>((latest, visit) => (!latest || visit.startsAt > latest.startsAt ? visit : latest), null);
  return last?.attendance === "no_show";
}

const LOSS: Record<string, LossReason> = {
  preco: "price",
  concorrente: "competitor",
  adiou: "time",
  horario: "time",
  [IDLE_LOSS_KEY]: "no_response",
};

/** Motivo do catálogo atual para o da oportunidade. O rótulo original vai na observação. */
export function lossReasonFor(key: string | null | undefined): LossReason {
  return (key && LOSS[key]) || "other";
}

/** Etapa do CRM atual que corresponde à coluna; é ela que alimenta os relatórios. */
export function leadKindFor(column: string | null): CrmStageKind | null {
  const kinds: Record<TargetColumn | "quote_sent", CrmStageKind> = {
    new_interest: "new", with_ai: "ai", waiting_team: "waiting_human", with_team: "human", scheduled: "scheduled", no_show: "scheduled",
    attended: "attended", quote_sent: "attended", starting_treatment: "won", resume_later: "lost",
  };
  return column && column in kinds ? kinds[column as keyof typeof kinds] : null;
}

export type FunnelEvent = "new" | "ai" | "waiting_human" | "human" | "scheduled" | "attended" | "won" | "lost" | "booking_canceled" | "no_show" | "quote_sent";

/** As três colunas de atendimento: quem conversa com o contato agora. */
export const ATTENDANCE_COLUMNS = ["with_ai", "waiting_team", "with_team"] as const;
export type AttendanceColumn = (typeof ATTENDANCE_COLUMNS)[number];
export const isAttendanceColumn = (column: string | null): column is AttendanceColumn => ATTENDANCE_COLUMNS.includes(column as AttendanceColumn);
const BEFORE_BOOKING = ["new_interest", ...ATTENDANCE_COLUMNS];

/**
 * Para onde um acontecimento do atendimento ou da agenda leva a primeira
 * avaliação. Só avança: quem a equipe já levou adiante não volta sozinho, e
 * a conversa muda de coluna de atendimento conforme quem atende.
 */
export function followColumn(current: string | null, event: FunnelEvent): TargetColumn | "quote_sent" | null {
  if (!current) return event === "scheduled" ? "scheduled" : null;
  switch (event) {
    case "ai": return current === "new_interest" || isAttendanceColumn(current) ? "with_ai" : null;
    case "waiting_human": return current === "new_interest" || isAttendanceColumn(current) ? "waiting_team" : null;
    case "human": return current === "new_interest" || isAttendanceColumn(current) ? "with_team" : null;
    case "scheduled":
      return [...BEFORE_BOOKING, "no_show", "resume_later"].includes(current) ? "scheduled" : null;
    case "attended":
      return [...BEFORE_BOOKING, "scheduled", "no_show", "resume_later"].includes(current) ? "attended" : null;
    case "no_show":
      return current === "scheduled" ? "no_show" : null;
    case "booking_canceled":
      return current === "scheduled" ? "with_ai" : null;
    case "quote_sent":
      return [...BEFORE_BOOKING, "scheduled", "no_show", "attended"].includes(current) ? "quote_sent" : null;
    case "won":
      return [...BEFORE_BOOKING, "scheduled", "no_show", "attended", "quote_sent", "resume_later"].includes(current) ? "starting_treatment" : null;
    case "lost":
      return [...BEFORE_BOOKING, "scheduled", "no_show"].includes(current) ? "resume_later" : null;
    default:
      return null;
  }
}

/** Colunas mais detalhadas que o CRM atual não distingue: o realinhamento as mantém. */
export const keepsFinerColumn = (current: string | null, target: string) =>
  (current === "quote_sent" && target === "attended") || (current === "no_show" && target === "scheduled");

export const stageNameKey = (name: string) => name.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
