import type { Json } from "../types";

/** Estado de uma função, visto como objeto (o contrato guarda `Json`). */
export type StateObject = { [key: string]: Json };

export function asObject(value: Json): StateObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/** Marca quem agiu nas auditorias gravadas pelo assistente. */
export function assistantMeta(userId: string, key: string): Record<string, unknown> {
  return { via: "assistant", capability: key, userId };
}

/** O núcleo recusou: o motivo vai para quem aplicou, em português. */
export function assertOk(result: { ok: boolean; error?: string }): void {
  if (!result.ok) throw new Error(result.error ?? "Não foi possível gravar a mudança.");
}

/** Aviso de impacto de uma mudança que vale para a conta toda; vazio com um agente só. */
export function impactNote(names: readonly string[] | undefined): string {
  return names && names.length > 1 ? `Isso muda para todos os agentes da conta: ${names.join(", ")}.` : "";
}
