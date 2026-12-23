import { prisma } from "@/lib/prisma";
import type { Niche } from "@/modules/agent-profile/fields";
import { getProfile } from "@/modules/agent-profile/service";
import { getCalendarFeatures } from "@/modules/scheduling/features";
import { getClinicorpStatus } from "@/modules/scheduling/clinicorp";
import { getCalendarIntegration } from "@/modules/scheduling/google";
import { getIcloudStatus } from "@/modules/scheduling/icloud";
import { emptyBrief } from "./rules";
import type { AgentBrief } from "./types";

/** Tudo que as regras precisam saber da conta e do agente, lido uma vez por chamada. Tudo filtrado por tenantId. */
export type BriefContext = {
  niche: Niche;
  brief: AgentBrief;
  /** Existe uma agenda que o agente consegue consultar e escrever. */
  hasAgenda: boolean;
  profileValues: Record<string, unknown>;
  /** Campos do Perfil lidos de material que o dono ainda não confirmou. */
  profileUnconfirmed: string[];
  /** Ações ligadas do agente, por chave. */
  actions: Map<string, { config: unknown }>;
  personaName: string | null;
  reminderConfigured: boolean;
};

/** A ficha guardada pode ser de uma versão antiga ou estar corrompida: lê com tolerância. */
export function normalizeBrief(stored: unknown, now: string): AgentBrief {
  const base = emptyBrief(now);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return base;
  if ((stored as { version?: unknown }).version !== 1) return base;
  return { ...base, ...(stored as Partial<AgentBrief>), version: 1 };
}

const safe = async <T>(run: () => Promise<T>, fallback: T): Promise<T> => run().catch(() => fallback);

/** Agenda conectada: o calendário está habilitado na conta E a integração existe sem erro de acesso. */
export async function hasConnectedAgenda(tenantId: string): Promise<boolean> {
  const features = await getCalendarFeatures(tenantId);
  if (features.googleEnabled && (await safe(() => getCalendarIntegration(tenantId), null))) return true;
  if (features.clinicorpEnabled && (await safe(() => getClinicorpStatus(tenantId), null))) return true;
  if (features.icloudEnabled) {
    const icloud = await safe(() => getIcloudStatus(tenantId), null);
    if (icloud && !icloud.authFailedAt && !icloud.connectionError) return true;
  }
  return false;
}

const personaNameOf = (draft: unknown): string | null => {
  const name = draft && typeof draft === "object" ? (draft as { agentName?: unknown }).agentName : null;
  return typeof name === "string" && name.trim() ? name.trim() : null;
};

/** `null` se o agente não é desta conta. */
export async function loadContext(tenantId: string, agentId: string, now: string): Promise<BriefContext | null> {
  const agent = await prisma.agent.findFirst({
    where: { id: agentId, tenantId },
    select: { brief: true, personaDraft: true, noShowConfig: true },
  });
  if (!agent) return null;
  const [profile, actions, hasAgenda] = await Promise.all([
    getProfile(tenantId),
    prisma.tenantAction.findMany({ where: { tenantId, agentId, enabled: true }, select: { key: true, config: true } }),
    hasConnectedAgenda(tenantId),
  ]);
  const scheduleConfig = actions.find((action) => action.key === "schedule_meeting")?.config as { reminderEnabled?: unknown } | null | undefined;
  return {
    niche: profile.niche,
    brief: normalizeBrief(agent.brief, now),
    hasAgenda,
    profileValues: profile.values as Record<string, unknown>,
    profileUnconfirmed: profile.unconfirmed,
    actions: new Map(actions.map((action) => [action.key, { config: action.config }])),
    personaName: personaNameOf(agent.personaDraft),
    // O lembrete do assistente liga `reminderEnabled` na agenda do agente; o de faltas, `noShowConfig`.
    reminderConfigured: (agent.noShowConfig as { enabled?: unknown } | null)?.enabled === true || scheduleConfig?.reminderEnabled === true,
  };
}
