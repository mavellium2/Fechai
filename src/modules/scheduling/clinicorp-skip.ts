import type { ClinicorpAgendaItem } from "./clinicorp";

/**
 * Consulta do Clinicorp que não recebe confirmação: o paciente remarcou,
 * desmarcou ou faltou. A recepção marca isso por etiqueta ("remarcou",
 * "Desmarcou") ou pelo status Faltou (`MISSED`). Conferido na varredura e de
 * novo logo antes do envio, então vale também para a etiqueta posta depois.
 */

const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const TAG_RULES: { pattern: RegExp; what: string }[] = [
  { pattern: /\bremarc/, what: "remarcou" },
  { pattern: /\bdesmarc/, what: "desmarcou" },
  { pattern: /\bfalt(ou|a)\b/, what: "faltou" },
];

/** Motivo para não confirmar, ou null quando a confirmação pode sair. */
export function clinicorpConfirmationSkip(item: Pick<ClinicorpAgendaItem, "tags" | "statusType" | "statusUnchecked">): string | null {
  for (const tag of item.tags ?? []) {
    const rule = TAG_RULES.find(({ pattern }) => pattern.test(normalize(tag)));
    if (rule) return `O paciente ${rule.what}: a consulta tem a etiqueta "${tag}" no Clinicorp.`;
  }
  if (item.statusType === "MISSED") return "O paciente faltou: a consulta está com o status Faltou no Clinicorp.";
  // Sem a lista de status não dá para saber se é Faltou: espera a próxima volta.
  if (item.statusUnchecked) return "Não foi possível conferir o status da consulta no Clinicorp. A confirmação tenta de novo na próxima conferência.";
  return null;
}
