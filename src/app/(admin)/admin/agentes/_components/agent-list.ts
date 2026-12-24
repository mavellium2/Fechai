import type { AdminAgentFleetItem } from "@/modules/agent-intelligence/types";

export type AgentStatusFilter = "all" | "enabled" | "disabled" | "cloned";
export type AgentSort = "client_asc" | "knowledge_desc" | "questions_desc" | "recent_desc";
export type AgentListFilters = { search: string; status: AgentStatusFilter; segment: string; sort: AgentSort };

export const ALL_SEGMENTS = "all";
export const NO_SEGMENT = "__none__";
export const EMPTY_AGENT_FILTERS: AgentListFilters = { search: "", status: "all", segment: ALL_SEGMENTS, sort: "client_asc" };

export type ClientGroup = Pick<AdminAgentFleetItem, "tenantId" | "tenantName" | "tenantSegment" | "tenantAgentLimit"> & {
  agents: AdminAgentFleetItem[];
  /** Total da empresa, sem os filtros: é o número que conta para o limite do plano. */
  totalAgents: number;
};

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function matchesStatus(agent: AdminAgentFleetItem, status: AgentStatusFilter): boolean {
  if (status === "enabled") return agent.enabled;
  if (status === "disabled") return !agent.enabled;
  if (status === "cloned") return Boolean(agent.clonedFromAgentId);
  return true;
}

function matches(agent: AdminAgentFleetItem, filters: AgentListFilters): boolean {
  if (!matchesStatus(agent, filters.status)) return false;
  if (filters.segment !== ALL_SEGMENTS && (agent.tenantSegment ?? NO_SEGMENT) !== filters.segment) return false;
  const query = plain(filters.search.trim());
  return !query || [agent.name, agent.tenantName, agent.tenantSegment ?? "", agent.objective].some((text) => plain(text).includes(query));
}

const total = (group: ClientGroup, read: (agent: AdminAgentFleetItem) => number) => group.agents.reduce((sum, agent) => sum + read(agent), 0);
const latest = (group: ClientGroup) => group.agents.reduce((max, agent) => (agent.updatedAt > max ? agent.updatedAt : max), "");

const COMPARE: Record<AgentSort, (a: ClientGroup, b: ClientGroup) => number> = {
  client_asc: () => 0,
  knowledge_desc: (a, b) => total(b, (x) => x.counts.documents) - total(a, (x) => x.counts.documents),
  questions_desc: (a, b) => total(b, (x) => x.counts.openGaps) - total(a, (x) => x.counts.openGaps),
  recent_desc: (a, b) => latest(b).localeCompare(latest(a)),
};

/** Agentes filtrados e agrupados por empresa. Empate cai na ordem alfabética. */
export function groupAgentsByClient(agents: AdminAgentFleetItem[], filters: AgentListFilters): ClientGroup[] {
  const totals = new Map<string, number>();
  for (const agent of agents) totals.set(agent.tenantId, (totals.get(agent.tenantId) ?? 0) + 1);
  const groups = new Map<string, ClientGroup>();
  for (const agent of agents) {
    if (!matches(agent, filters)) continue;
    const group = groups.get(agent.tenantId);
    if (group) group.agents.push(agent);
    else groups.set(agent.tenantId, {
      tenantId: agent.tenantId, tenantName: agent.tenantName, tenantSegment: agent.tenantSegment,
      tenantAgentLimit: agent.tenantAgentLimit, totalAgents: totals.get(agent.tenantId) ?? 0, agents: [agent],
    });
  }
  return [...groups.values()].sort((a, b) => COMPARE[filters.sort](a, b) || a.tenantName.localeCompare(b.tenantName, "pt-BR"));
}
