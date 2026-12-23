/** Lê o que o prompt do fluxo precisa: ficha, pergunta da vez, cartões pendentes e a dor sugerida. */
import type { Actor, AssistantService } from "../types";
import { discoveryFrom } from "../chat/first-agent";
import { automaticKinds, pendingAutomatic } from "./automatic";
import { painOf } from "./greeting";
import type { FlowSnapshot } from "./prompt";
import type { FlowDeps, FlowEntry } from "./types";

export type SnapshotInput = { actor: Actor; entry: FlowEntry; deps: FlowDeps; service: AssistantService; quickTestShown: boolean };

const TASKS_DONE = new Set(["confirmado", "a_confirmar"]);

export async function loadFlowSnapshot({ actor, entry, deps, service, quickTestShown }: SnapshotInput): Promise<FlowSnapshot> {
  const [brief, profile, changes] = await Promise.all([
    deps.brief.getBrief(actor.tenantId, actor.agentId),
    deps.profile(actor.tenantId),
    service.listChanges(actor, 30).catch(() => []),
  ]);
  const next = await deps.brief.nextQuestion(actor.tenantId, actor.agentId);
  const pain = painOf(profile.values);
  const role = pain ? deps.suggestFunctionByPain(pain, profile.niche) : null;
  const tasks = TASKS_DONE.has(brief.tasks.state) ? (brief.tasks.value ?? []) : [];
  return {
    entry,
    brief,
    next,
    role: brief.role.value,
    suggestion: pain && role ? { pain, role } : null,
    pendingCards: tasks.length ? pendingAutomatic(automaticKinds(tasks, brief.role.value), changes) : [],
    discovery: discoveryFrom(profile.niche, profile.values),
    quickTestShown,
  };
}
