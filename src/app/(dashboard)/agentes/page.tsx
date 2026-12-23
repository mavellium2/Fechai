import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/session";
import type { PersonaAnswers } from "@/modules/agent-engine/persona";
import { draftProgress } from "@/modules/first-agent/brief-panel";
import { listDrafts } from "@/modules/first-agent/drafts";
import { AgentsFrame, getAgentsNavigation } from "./AgentsFrame";
import { AgentDirectory } from "./AgentDirectory";

export const metadata: Metadata = { title: "Agentes" };

export default async function AgentesPage() {
  const { tenantId } = await requirePagePermission("agentes:configurar");
  const [[agents, usage], drafts] = await Promise.all([getAgentsNavigation(tenantId), listDrafts(tenantId)]);
  const draftIds = new Set(drafts.map(draft => draft.id));
  return <AgentsFrame><AgentDirectory usage={usage}
    drafts={drafts.map(draft => ({ id: draft.id, name: draft.name, progress: draftProgress(draft.lastCode) }))}
    agents={agents.filter(agent => !draftIds.has(agent.id)).map(agent => {
    const persona = (agent.personaDraft ?? {}) as Partial<PersonaAnswers>;
    return { id: agent.id, name: agent.name, enabled: agent.enabled, isPrimary: agent.isPrimary,
      caption: persona.sector || "Atendimento", description: persona.objective || persona.offer || "" };
  })} /></AgentsFrame>;
}
