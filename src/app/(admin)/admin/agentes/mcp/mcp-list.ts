import type { ProposalStatus } from "@/modules/agent-mcp/proposals";

/** Datas chegam escritas do servidor ("Vence em 12 dias"), para a tela não divergir na primeira pintura. */
export type TokenState = "active" | "expired" | "revoked";
export type TokenRow = {
  id: string; tenantId: string; tenantName: string; tenantActive: boolean; label: string; prefix: string; scopes: string[];
  createdBy: string | null; state: TokenState; expiry: string; expiresSoon: boolean; lastUse: string;
};
export type ProposalRow = { id: string; tenantId: string; tenantName: string; agentName: string; reason: string; status: ProposalStatus; when: string; deadline: string | null };

export type TokenFilter = "all" | TokenState;
export type ProposalFilter = "all" | "pending" | "closed";

export const MIN_TTL_DAYS = 1;
export const MAX_TTL_DAYS = 365;

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export const matchesToken = (row: Pick<TokenRow, "state">, filter: TokenFilter) => filter === "all" || row.state === filter;
export const matchesProposal = (row: Pick<ProposalRow, "status">, filter: ProposalFilter) => filter === "all" || (row.status === "pending") === (filter === "pending");

export function visibleTokens(rows: readonly TokenRow[], filter: TokenFilter, search: string): TokenRow[] {
  const query = plain(search);
  return rows.filter((row) => matchesToken(row, filter) && (!query || [row.label, row.tenantName, row.prefix, row.createdBy ?? ""].some((text) => plain(text).includes(query))));
}

/** Agrupa por empresa em ordem alfabética e mantém a ordem recebida dentro de cada uma. */
export function groupByCompany<T extends { tenantId: string; tenantName: string }>(rows: readonly T[]): { tenantId: string; tenantName: string; rows: T[] }[] {
  const groups = new Map<string, { tenantId: string; tenantName: string; rows: T[] }>();
  for (const row of rows) {
    const group = groups.get(row.tenantId);
    if (group) group.rows.push(row);
    else groups.set(row.tenantId, { tenantId: row.tenantId, tenantName: row.tenantName, rows: [row] });
  }
  return [...groups.values()].sort((a, b) => a.tenantName.localeCompare(b.tenantName, "pt-BR"));
}

/** O que falta para criar o token, em texto: botão desligado sem motivo não ajuda ninguém. */
export function missingForToken(form: { tenantId: string; label: string; scopes: readonly string[]; ttlDays: number }): string | null {
  if (!form.tenantId) return "Escolha a empresa.";
  if (form.scopes.length === 0) return "Marque pelo menos uma permissão.";
  if (!Number.isInteger(form.ttlDays) || form.ttlDays < MIN_TTL_DAYS || form.ttlDays > MAX_TTL_DAYS) return `A validade vai de ${MIN_TTL_DAYS} a ${MAX_TTL_DAYS} dias.`;
  if (!form.label.trim()) return "Dê um nome ao token.";
  return null;
}

/** Conteúdo do `.mcp.json`. Leva o nome da variável, nunca o token: o arquivo costuma ir para o git. */
export function mcpConfig(serverUrl: string): string {
  return JSON.stringify({ mcpServers: { fechai: { type: "http", url: serverUrl, headers: { Authorization: "Bearer ${FECHAI_MCP_TOKEN}" } } } }, null, 2);
}
