import { DetailHeader } from "@/components/ui/detail-header";
import { appBaseUrl } from "@/lib/app-url";
import { relativeTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { requireSuperadmin } from "@/lib/session";
import { listAllProposals, type ProposalAdminRow } from "@/modules/agent-mcp/proposal-list";
import { listAllMcpTokens, MCP_TOKEN_PREFIX, mcpTokenState, type McpTokenAdminRow } from "@/modules/agent-mcp/tokens";
import type { ProposalRow, TokenRow } from "./mcp-list";
import { McpHub, type McpTab } from "./McpHub";

export const metadata = { title: "Acesso MCP" };

const SOON_MS = 7 * 24 * 60 * 60 * 1000;
const tabOf = (value: unknown): McpTab => (value === "novo" || value === "propostas" ? value : "tokens");

function toTokenRow(token: McpTokenAdminRow, now: Date): TokenRow {
  const state = mcpTokenState(token, now);
  const expiry = {
    active: `Vence ${relativeTime(token.expiresAt, now)}`,
    expired: `Venceu ${relativeTime(token.expiresAt, now)}`,
    revoked: `Revogado ${token.revokedAt ? relativeTime(token.revokedAt, now) : ""}`,
  }[state];
  return {
    id: token.id, tenantId: token.tenantId, tenantName: token.tenantName, tenantActive: token.tenantActive, label: token.label,
    prefix: `${MCP_TOKEN_PREFIX}${token.tokenPrefix}`, scopes: token.scopes, createdBy: token.createdByEmail, state, expiry,
    expiresSoon: state === "active" && token.expiresAt.getTime() - now.getTime() <= SOON_MS,
    lastUse: token.lastUsedAt ? `Usado ${relativeTime(token.lastUsedAt, now)}` : "Nunca usado",
  };
}

const toProposalRow = ({ createdAt, expiresAt, decidedAt, ...row }: ProposalAdminRow, now: Date): ProposalRow => ({
  ...row,
  when: decidedAt ? `Decidida ${relativeTime(decidedAt, now)}` : `Criada ${relativeTime(createdAt, now)}`,
  deadline: row.status === "pending" ? `Vence ${relativeTime(expiresAt, now)}` : null,
});

export default async function AdminMcpPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  await requireSuperadmin();
  const now = new Date();
  const [params, baseUrl, tenants, tokens, proposals] = await Promise.all([
    searchParams,
    appBaseUrl(),
    // Conta suspensa é recusada na autenticação: um token dela nasceria sem funcionar.
    prisma.tenant.findMany({ where: { status: "active" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listAllMcpTokens(),
    listAllProposals(now),
  ]);

  return (
    <div className="w-full space-y-4">
      <DetailHeader back={{ href: "/admin/agentes", label: "Agentes" }} title="Acesso MCP" description="Conecte uma ferramenta de IA, como o Claude Code, aos agentes de uma empresa." />
      <McpHub
        tenants={tenants} tokens={tokens.map((token) => toTokenRow(token, now))} proposals={proposals.map((proposal) => toProposalRow(proposal, now))}
        serverUrl={`${baseUrl}/api/mcp`} now={now.toISOString()} initialTab={tabOf(params.aba)}
      />
    </div>
  );
}
