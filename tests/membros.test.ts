import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

/**
 * SEG-03: membros e papéis. A equipe sai de um helper só (que ignora
 * desativado), todo usuário novo nasce com o papel explícito e a personificação
 * guarda o admin real.
 */

const auth = vi.hoisted(() => vi.fn());
const impersonation = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/impersonation", () => ({ getImpersonation: impersonation }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("NEXT_REDIRECT"); }) }));

import { requireTenant } from "@/lib/session";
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

describe("membro na sessão", () => {
  it("devolve o papel da pessoa logada", async () => {
    auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER", teamRole: "AGENT" } });
    impersonation.mockResolvedValue(null);
    const { member } = await requireTenant();
    expect(member).toEqual({ userId: "u-1", tenantId: "t-1", teamRole: "AGENT", actorUserId: "u-1", impersonating: false });
  });

  it("na personificação o painel é do cliente, mas o autor é o admin real", async () => {
    auth.mockResolvedValue({ user: { id: "admin-1", tenantId: "t-admin", role: "SUPERADMIN", teamRole: "OWNER" } });
    impersonation.mockResolvedValue({ userId: "u-1", email: "dono@clinica.test", role: "OWNER", tenantId: "t-1", teamRole: "ADMIN" });
    const { member, tenantId, session } = await requireTenant();
    expect(tenantId).toBe("t-1");
    expect(session.user.id).toBe("u-1");
    expect(member).toEqual({ userId: "u-1", tenantId: "t-1", teamRole: "ADMIN", actorUserId: "admin-1", impersonating: true });
  });

  it("cookie de personificação de antes do SEG-03 vale como Dono", async () => {
    auth.mockResolvedValue({ user: { id: "admin-1", tenantId: "t-admin", role: "SUPERADMIN", teamRole: "OWNER" } });
    impersonation.mockResolvedValue({ userId: "u-1", email: "dono@clinica.test", role: "OWNER", tenantId: "t-1" });
    const { member } = await requireTenant();
    expect(member.teamRole).toBe("OWNER");
  });

  it("papel desconhecido no token cai em Dono só para sessões antigas, nunca vira outro papel", async () => {
    auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER" } });
    impersonation.mockResolvedValue(null);
    const { member } = await requireTenant();
    expect(member.teamRole).toBe("OWNER");
  });
});
