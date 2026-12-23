/** Funções puras da tela do assistente (sem import de banco: o componente é "use client"). */
import { MULTIPLE_MARK } from "@/modules/agent-assistant/flow/multiple";
import type { ChangeView, Json } from "@/modules/agent-assistant/types";

/** Opções de uma pergunta: linhas "- opção" no fim da fala do assistente; `[varias]` antes delas liga a múltipla escolha. */
export function splitOptions(content: string): { text: string; options: string[]; multiple: boolean } {
  const lines = content.trimEnd().split("\n");
  const options: string[] = [];
  while (lines.length > 1 && /^\s*[-•]\s+\S/.test(lines[lines.length - 1])) {
    options.unshift(lines.pop()!.replace(/^\s*[-•]\s+/, "").trim());
  }
  const multiple = lines.at(-1)?.trim().toLowerCase() === MULTIPLE_MARK;
  if (multiple) lines.pop();
  // A marca nunca aparece para o dono, nem quando a lista não vira botões.
  const clean = (rows: string[]) => rows.filter((row) => row.trim().toLowerCase() !== MULTIPLE_MARK).join("\n").trim();
  if (options.length < 2 || options.length > 8) return { text: clean(content.trim().split("\n")), options: [], multiple: false };
  return { text: clean(lines), options, multiple };
}

/** Texto curto de um estado (Json) para o antes/depois do cartão. */
/** Campos que só servem à conferência (aviso de prompt editado); o cartão os mostra à parte. */
const HIDDEN_KEYS = ["promptEditedByHand", "handEditedPrompt"];

export function describeState(value: Json): string {
  if (value === null) return "Nada definido";
  if (typeof value === "boolean") return value ? "Ligado" : "Desligado";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(describeState).join(", ") || "Vazio";
  return Object.entries(value).filter(([key]) => !HIDDEN_KEYS.includes(key)).map(([key, item]) => `${key}: ${describeState(item)}`).join("\n");
}

export type CardMode = "pending" | "applied" | "closed" | "outdated";

export function cardMode(change: Pick<ChangeView, "status" | "expiresAt">, now = Date.now()): CardMode {
  if (change.status === "applied") return "applied";
  if (change.status === "stale") return "outdated";
  if (change.status === "pending") return new Date(change.expiresAt).getTime() <= now ? "outdated" : "pending";
  if (change.status === "expired") return "outdated";
  return "closed";
}

export const CLOSED_LABEL: Record<string, string> = { rejected: "Cancelada", undone: "Desfeita" };
