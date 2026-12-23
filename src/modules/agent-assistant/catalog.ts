import type { Capability, CapabilityKey } from "./types";
import { agentEnabledCapability } from "./capabilities/agent-enabled";
import { audioCapability } from "./capabilities/audio";
import { followUpCapability } from "./capabilities/follow-up";
import { handoffCapability } from "./capabilities/handoff";
import { businessInfoCapability } from "./capabilities/business-info";
import { personaCapability } from "./capabilities/persona";
import { scheduleCapability } from "./capabilities/schedule";
import { reminderCapability } from "./capabilities/reminder";

/**
 * Lista única do que o assistente sabe mexer (fase 1). Função nova entra aqui
 * na mesma entrega em que a tela manual ganha a opção.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const CATALOG: Record<CapabilityKey, Capability<any>> = {
  persona: personaCapability,
  follow_up: followUpCapability,
  handoff_human: handoffCapability,
  audio: audioCapability,
  agent_enabled: agentEnabledCapability,
  schedule: scheduleCapability,
  business_info: businessInfoCapability,
  reminder: reminderCapability,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getCapability(key: string): Capability<any> | null {
  return Object.prototype.hasOwnProperty.call(CATALOG, key) ? CATALOG[key as CapabilityKey] : null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function listCapabilities(): Capability<any>[] {
  return Object.values(CATALOG);
}
