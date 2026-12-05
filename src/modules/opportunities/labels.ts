import type { LossReason } from "@prisma/client";

/** Importável por client component. */
export const LOSS_REASON_LABELS: Record<LossReason, string> = {
  price: "Preço",
  fear: "Medo",
  time: "Falta de tempo",
  competitor: "Escolheu outra clínica",
  no_response: "Sem resposta",
  other: "Outro",
};

export const LOSS_REASON_OPTIONS = Object.entries(LOSS_REASON_LABELS).map(([value, label]) => ({ value, label }));

export const OPPORTUNITY_TITLE_MAX = 120;
export const OPPORTUNITY_NOTE_MAX = 500;
/** Teto de sanidade do valor estimado (R$ 10 milhões), em centavos. */
export const OPPORTUNITY_VALUE_MAX = 1_000_000_000;

/** "1.500,50", "R$ 1.500" ou "1500.5" em centavos; `null` quando não é um valor. */
export function parseBRLToCents(raw: string): number | null {
  const text = raw.replace(/R\$|\s/g, "");
  const plain = text.includes(",") ? text.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, "") : text;
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  const cents = Math.round(Number(plain) * 100);
  return cents <= OPPORTUNITY_VALUE_MAX ? cents : null;
}
