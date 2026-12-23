import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * SEG-03: membros e papéis. A equipe sai de um helper só (que ignora
 * desativado), todo usuário novo nasce com o papel explícito e as áreas da
 * conta e do suporte usam guardas próprias (SEG-19).
 */

const auth = vi.hoisted(() => vi.fn());
const panel = vi.hoisted(() => vi.fn());
const recordVisit = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/modules/admin/support-panel", () => ({ supportPanel: panel }));
vi.mock("@/modules/product-usage/track", () => ({ recordVisit }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); }),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));

import { POST as trackUsage } from "@/app/api/usage/route";
import { assertPermission, PermissionDeniedError, requirePagePermission, requirePermission, requireSuperadmin, requireTenant } from "@/lib/session";
import { teamMemberWhere } from "@/modules/team/members";

const ROOT = path.resolve(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

describe("equipe da clínica (SEG-03)", () => {
  it("a equipe é login de cliente, que usa o produto e está ativo", () => {
    expect(teamMemberWhere("t-1")).toEqual({ tenantId: "t-1", role: "OWNER", usesProduct: true, active: true });
  });

  it("nenhuma tela monta a equipe por conta própria", () => {
    const offenders = walk(path.join(ROOT, "src"))
      .filter((file) => !file.endsWith(path.join("team", "members.ts")))
      .filter((file) => /role: "OWNER", usesProduct: true/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });

  it("todo usuário criado no app informa o papel na equipe", () => {
    const creates = walk(path.join(ROOT, "src")).flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [...text.matchAll(/\.user\.create\(\{([\s\S]*?)\n\s{4}\}\);/g)].map((m) => ({ file, body: m[1] }));
    });
    expect(creates.length).toBeGreaterThan(0);
    for (const { file, body } of creates) expect(body, path.relative(ROOT, file)).toContain("teamRole");
  });
});

describe("telemetria do painel", () => {
  it("contabiliza só a visita da pessoa autenticada à própria conta", async () => {
    auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER", teamRole: "VIEWER" } });
    const visit = () => new Request("http://localhost/api/usage", {
      method: "POST",
      body: JSON.stringify({ area: "inicio", tenantId: "t-2", userId: "u-2" }),
    });

    await expect(trackUsage(visit())).resolves.toMatchObject({ status: 204 });
    expect(recordVisit).toHaveBeenCalledExactlyOnceWith({ area: "inicio", tenantId: "t-1", userId: "u-1" });

    recordVisit.mockClear();
    auth.mockResolvedValue({ user: { id: "admin-1", tenantId: "t-admin", role: "SUPERADMIN", teamRole: "OWNER" } });
    await expect(trackUsage(visit())).rejects.toThrow("NEXT_REDIRECT /admin/clientes");
    expect(recordVisit).not.toHaveBeenCalled();
  });
});

describe("membro na sessão", () => {
  it("devolve o papel da pessoa logada", async () => {
    auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER", teamRole: "AGENT" } });
    const { member } = await requireTenant();
    expect(member).toEqual({ userId: "u-1", tenantId: "t-1", teamRole: "AGENT", actorUserId: "u-1", impersonating: false });
  });

  it("com o painel de um cliente aberto, o superadmin age como o Dono e continua sendo o autor", async () => {
    const admin = { user: { id: "admin-1", tenantId: "t-admin", role: "SUPERADMIN", teamRole: "OWNER" }, expires: "" };
    auth.mockResolvedValue(admin);
    panel.mockResolvedValue({
      tenantId: "t-1", owner: { id: "dono-1", email: "dono@clinica.test" },
      deniedPermissions: ["conta:gerenciar", "conversas:ver", "crm:ver"],
    });

    const { member, tenantId } = await requireTenant();
    expect(tenantId).toBe("t-1");
    expect(member).toMatchObject({ userId: "dono-1", teamRole: "OWNER", actorUserId: "admin-1", impersonating: true });
    await expect(requirePermission("agentes:configurar")).resolves.toBeTruthy();
    await expect(requirePermission("conversas:ver")).rejects.toThrow(PermissionDeniedError);
    await expect(requirePermission("conta:gerenciar")).rejects.toThrow(PermissionDeniedError);
    await expect(requirePagePermission("crm:ver")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(() => assertPermission(admin, "crm:operar")).toThrow(PermissionDeniedError);
    // A área administrativa só abre de novo depois de sair do painel.
    await expect(requireSuperadmin()).rejects.toThrow("NEXT_REDIRECT /inicio");
    await expect(requireSuperadmin({ allowSupport: true })).resolves.toBe(admin);
  });

  it("sem painel aberto, o superadmin não entra em conta nenhuma", async () => {
    panel.mockResolvedValue(null);
    auth.mockResolvedValue({ user: { id: "admin-1", tenantId: "t-admin", role: "SUPERADMIN", teamRole: "OWNER" }, expires: "" });
    await expect(requireTenant()).rejects.toThrow("NEXT_REDIRECT /admin/clientes");
    await expect(requirePermission("crm:operar")).rejects.toThrow("NEXT_REDIRECT /admin/clientes");
  });

  it("a guarda de superadmin recusa outros papéis e aceita quem não ativou o segundo fator", async () => {
    panel.mockResolvedValue(null);
    auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER", teamRole: "OWNER" } });
    await expect(requireSuperadmin()).rejects.toThrow("NEXT_REDIRECT /inicio");
    const admin = { user: { id: "admin-1", tenantId: "t-admin", role: "SUPERADMIN", teamRole: "OWNER" } };
    auth.mockResolvedValue(admin);
    await expect(requireSuperadmin()).resolves.toBe(admin);
  });

  it("papel desconhecido no token cai em Dono só para sessões antigas, nunca vira outro papel", async () => {
    auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER" } });
    const { member } = await requireTenant();
    expect(member.teamRole).toBe("OWNER");
  });
});
