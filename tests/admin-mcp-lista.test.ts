import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ agentChangeProposal: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/audit/log", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/app-url", () => ({ appBaseUrl: vi.fn() }));

import { groupByCompany, matchesProposal, mcpConfig, missingForToken, visibleTokens, type TokenRow } from "@/app/(admin)/admin/agentes/mcp/mcp-list";
import { listAllProposals } from "@/modules/agent-mcp/proposal-list";
import { MCP_MAX_TTL_DAYS, validateIssueInput } from "@/modules/agent-mcp/tokens";

const token = (id: string, tenantName: string, state: TokenRow["state"], label = id): TokenRow => ({
  id, tenantId: tenantName, tenantName, tenantActive: true, label, prefix: "fch_mcp_abcd1234", scopes: ["read"], createdBy: "equipe@exemplo.com", state, expiry: "", expiresSoon: false, lastUse: "",
});
const rows = [token("a", "Zeta", "active", "Claude Code"), token("b", "Ágil", "revoked"), token("c", "Zeta", "expired")];

describe("lista de tokens MCP", () => {
  it("filtra por situação junto com a busca, sem acento", () => {
    expect(visibleTokens(rows, "active", "").map((row) => row.id)).toEqual(["a"]);
    expect(visibleTokens(rows, "all", "agil").map((row) => row.id)).toEqual(["b"]);
    expect(visibleTokens(rows, "expired", "claude")).toEqual([]);
  });

  it("agrupa por empresa em ordem alfabética sem mudar a ordem de dentro", () => {
    expect(groupByCompany(rows).map((group) => [group.tenantName, group.rows.map((row) => row.id)])).toEqual([["Ágil", ["b"]], ["Zeta", ["a", "c"]]]);
  });
});

describe("criação de token MCP", () => {
  const form = { tenantId: "t", label: "Claude", scopes: ["read"], ttlDays: 30 };

  it("diz o que falta, uma coisa por vez", () => {
    expect(missingForToken({ ...form, tenantId: "", scopes: [] })).toBe("Escolha a empresa.");
    expect(missingForToken({ ...form, scopes: [] })).toBe("Marque pelo menos uma permissão.");
    expect(missingForToken({ ...form, label: "  " })).toBe("Dê um nome ao token.");
    expect(missingForToken(form)).toBeNull();
  });

  it("aceita e recusa a mesma validade que o servidor", () => {
    for (const ttlDays of [0, 1, 1.5, 30, MCP_MAX_TTL_DAYS, MCP_MAX_TTL_DAYS + 1, Number.NaN]) {
      expect(missingForToken({ ...form, ttlDays }) === null).toBe(validateIssueInput({ ...form, ttlDays }).ok);
    }
  });

  it("o arquivo de exemplo aponta para este servidor e lê o token da variável", () => {
    expect(JSON.parse(mcpConfig("http://localhost:3001/api/mcp")).mcpServers.fechai).toEqual({ type: "http", url: "http://localhost:3001/api/mcp", headers: { Authorization: "Bearer ${FECHAI_MCP_TOKEN}" } });
  });
});

describe("propostas de todas as contas", () => {
  beforeEach(() => vi.clearAllMocks());
  const now = new Date("2026-12-24T12:00:00Z");
  const row = (id: string, status: string, expiresAt: string) => ({ id, tenantId: "t", reason: "Ajuste", status, createdAt: now, expiresAt: new Date(expiresAt), decidedAt: null, tenant: { name: "Clínica" }, agent: { name: "Sofia" } });

  it("traz primeiro as que esperam decisão; pendente fora do prazo já conta como vencida", async () => {
    db.agentChangeProposal.findMany.mockResolvedValueOnce([row("p", "pending", "2026-12-30")]).mockResolvedValueOnce([row("v", "pending", "2026-12-20"), row("a", "applied", "2026-12-20")]);
    const list = await listAllProposals(now);
    expect(list.map((item) => [item.id, item.status])).toEqual([["p", "pending"], ["v", "expired"], ["a", "applied"]]);
    expect(list.filter((item) => matchesProposal(item, "pending")).map((item) => item.id)).toEqual(["p"]);
    expect(list.filter((item) => matchesProposal(item, "closed")).map((item) => item.id)).toEqual(["v", "a"]);
    expect(list[0]).toMatchObject({ tenantName: "Clínica", agentName: "Sofia" });
  });
});
