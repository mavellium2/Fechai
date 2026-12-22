import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireProductAccess: vi.fn(), requirePermission: vi.fn(), scope: vi.fn(), list: vi.fn(), filters: vi.fn(),
}));

vi.mock("@/lib/require-product", () => ({ requireProductAccess: mocks.requireProductAccess }));
vi.mock("@/lib/session", () => ({
  requirePermission: mocks.requirePermission,
  PermissionDeniedError: class PermissionDeniedError extends Error {},
}));
vi.mock("@/modules/audit/tenant-history", () => ({
  tenantAuditScope: mocks.scope, listTenantAuditHistory: mocks.list, tenantAuditFilters: mocks.filters,
}));

import { GET } from "@/app/api/configuracoes/historico/exportar/route";
import { PermissionDeniedError } from "@/lib/session";

const download = () => GET(new Request("https://fechai.example.test/api/configuracoes/historico/exportar?pessoa=suporte&cursor=ignorado"));
const member = { tenantId: "clinica-sintetica", teamRole: "ADMIN" };
const scope = { member, unitIds: null };
const row = {
  id: "loga", createdAt: new Date("2026-12-07T13:00:00Z"), actorLabel: '\t+Equipe; "Filial"\nSul',
  roleLabel: "Admin", eventLabel: "Atualizou a unidade", unitLabel: null, ip: null,
  changes: [{ field: "Ativo", before: "Não", after: "Sim" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requirePermission.mockResolvedValue({ member });
  mocks.scope.mockResolvedValue(scope);
  mocks.filters.mockReturnValue({ pessoa: "suporte", cursor: "ignorado" });
});

describe("download CSV do histórico da clínica", () => {
  it("recusa ausência de permissão ou escopo sem consultar eventos", async () => {
    mocks.requirePermission.mockRejectedValueOnce(new PermissionDeniedError("auditoria:ver"));
    expect((await download()).status).toBe(403);
    expect(mocks.scope).not.toHaveBeenCalled();
    mocks.scope.mockResolvedValueOnce(null);
    expect((await download()).status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("exporta todas as páginas dos filtros, sem cache e com células protegidas", async () => {
    mocks.list.mockResolvedValueOnce({ rows: [row], nextCursor: "proxima-pagina" });
    mocks.list.mockResolvedValueOnce({ rows: [{
      ...row, actorLabel: "Suporte Mavellium", supportDetail: { reason: "=Motivo informado no atendimento", ticket: "OP-19" },
    }], nextCursor: null });
    const result = await download();
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(result.headers.get("content-disposition")).toMatch(/^attachment; filename="fechai-historico-.*\.csv"$/);
    const csv = await result.text();
    expect(csv).toContain('"Data e hora (UTC)"');
    expect(csv).toContain(`"' +Equipe; ""Filial"" Sul"`);
    expect(csv).toContain("Suporte Mavellium");
    expect(csv).toContain('"\'=Motivo informado no atendimento"');
    expect(csv).toContain('"OP-19"');
    expect(csv.split("\r\n")).toHaveLength(4);
    expect(mocks.requirePermission).toHaveBeenCalledWith("auditoria:ver");
    expect(mocks.list).toHaveBeenNthCalledWith(1, scope, { pessoa: "suporte", cursor: undefined });
    expect(mocks.list).toHaveBeenNthCalledWith(2, scope, { pessoa: "suporte", cursor: "proxima-pagina" });
  });

  it("exporta o resumo de retenção em uma coluna própria", async () => {
    mocks.list.mockResolvedValueOnce({
      rows: [{ ...row, retentionSummary: ["Conversas inativas · 12", "Referências de áudio · 8"] }],
      nextCursor: null,
    });
    const csv = await (await download()).text();
    expect(csv).toContain('"Simulação de retenção"');
    expect(csv).toContain('"Conversas inativas · 12 | Referências de áudio · 8"');
  });
});
