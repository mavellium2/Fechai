import type { CrmStageKind, LossReason } from "@prisma/client";
import { IDLE_LOSS_KEY } from "@/modules/lead-insights/categories";

/**
 * Regras puras da migração do CRM atual para o funil "Primeira avaliação"
 * (spec, seção 7; decisões no plano, seção 4).
 */

export type TargetColumn =
  | "new_interest" | "talking" | "scheduled" | "no_show" | "attended" | "starting_treatment" | "resume_later";

const BY_KIND: Record<CrmStageKind, TargetColumn> = {
  new: "new_interest",
  ai: "talking",
  waiting_human: "talking",
  human: "talking",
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

export const stageNameKey = (name: string) => name.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
