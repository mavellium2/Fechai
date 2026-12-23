/**
 * Descoberta do cliente como DADO para o modo `agent_flow` (o antigo `first_agent`,
 * que segue aceito como apelido de `entry: "primeiro"`). A saudação e o roteiro
 * moram em `flow/`. Aqui ficam só as partes puras da descoberta.
 */
import { fieldByKey, formatFieldValue, type Niche } from "@/modules/agent-profile/fields";

/** `first_agent` é o apelido antigo de `agent_flow` com `entry: "primeiro"`. */
export type AssistantMode = "first_agent" | "agent_flow";

/**
 * TODO: trocar por `discoveryFields` de `agent-profile/fields.ts` quando o
 * helper do onboarding só de descoberta existir (campos com `phase: "discovery"`).
 */
export const DISCOVERY_KEYS = ["businessType", "tasks", "separations", "attendance", "treatments", "operation", "propertyTypes"] as const;

/** Descoberta já formatada: rótulo e valor em texto, na ordem de `DISCOVERY_KEYS`. */
export type Discovery = { label: string; value: string }[];

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Descoberta como DADO: sem tag de fechamento e sem excesso. */
export function discoveryText(discovery: Discovery): string {
  if (!discovery.length) return "(nada descoberto ainda)";
  return discovery
    .map((d) => `- ${oneLine(d.label)}: ${oneLine(d.value)}`)
    .join("\n")
    .replace(/<\/?\s*(descoberta|estado_atual|dados|ficha)\s*>/gi, "")
    .slice(0, 2500);
}

/** Valores do Perfil -> descoberta formatada. */
export function discoveryFrom(niche: Niche, values: Record<string, unknown>): Discovery {
  return DISCOVERY_KEYS.flatMap((key) => {
    const field = fieldByKey(key, niche);
    const value = field ? formatFieldValue(field, values[key] as never) : "";
    return field && value ? [{ label: field.label, value }] : [];
  });
}
