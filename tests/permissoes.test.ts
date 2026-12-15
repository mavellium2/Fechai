import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SEG-05: matriz de permissões por papel na equipe e a recusa no servidor.
 * Cada linha abaixo é uma célula da matriz do card, com o porquê quando não é óbvio.
 */

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/impersonation", () => ({ getImpersonation: vi.fn(async () => null) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("NEXT_REDIRECT"); }),
  notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
// Nenhuma consulta pode acontecer antes da recusa: o banco simulado explode se for usado.
const untouchable = new Proxy({}, { get: () => { throw new Error("o banco não podia ser consultado antes da permissão"); } });
vi.mock("@/lib/prisma", () => ({ prisma: untouchable }));

import { hasPermission, permissionsOf, PERMISSIONS, teamRolesWith, type Permission } from "@/lib/permissions";
import { PermissionDeniedError, requirePagePermission, requirePermission } from "@/lib/session";

const sim = true;
const nao = false;

/** [permissão, Dono, Admin, Atendente, Visualizador] */
const MATRIZ: [Permission, boolean, boolean, boolean, boolean][] = [
  ["conversas:ver", sim, sim, sim, sim],
  ["conversas:atender", sim, sim, sim, nao],
  ["agenda:operar", sim, sim, sim, nao],
  ["agentes:configurar", sim, sim, nao, nao],
  ["perfil:responder", sim, sim, sim, sim],
  ["integracoes:gerenciar", sim, sim, nao, nao],
  ["disparos:gerenciar", sim, sim, nao, nao],
  ["campanhas:gerenciar", sim, sim, nao, nao],
  ["relatorios:ver", sim, sim, nao, sim],
  ["relatorios:editar", sim, sim, nao, nao],
  ["crm:ver", sim, sim, sim, sim],
  ["crm:operar", sim, sim, sim, nao],
  ["crm:configurar", sim, sim, nao, nao],
  ["perguntas:ver", sim, sim, sim, nao],
  ["pacientes:lgpd", sim, sim, nao, nao],
  ["usuarios:gerenciar", sim, sim, nao, nao],
  ["auditoria:ver", sim, sim, nao, nao],
  ["conta:gerenciar", sim, nao, nao, nao],
];

describe("matriz de permissões (SEG-05)", () => {
  it("cobre todas as permissões do catálogo", () => {
    expect(MATRIZ.map(([permission]) => permission).sort()).toEqual(Object.keys(PERMISSIONS).sort());
  });

  for (const [permission, owner, admin, agent, viewer] of MATRIZ) {
    it(`${permission}: Dono ${owner ? "sim" : "não"}, Admin ${admin ? "sim" : "não"}, Atendente ${agent ? "sim" : "não"}, Visualizador ${viewer ? "sim" : "não"}`, () => {
      expect(hasPermission("OWNER", permission)).toBe(owner);
      expect(hasPermission("ADMIN", permission)).toBe(admin);
      expect(hasPermission("AGENT", permission)).toBe(agent);
      expect(hasPermission("VIEWER", permission)).toBe(viewer);
    });
  }

  it("nega papel desconhecido, ausente ou de plataforma", () => {
    for (const role of [undefined, null, "", "SUPERADMIN", "owner", "toString", "__proto__"]) {
      expect(hasPermission(role as string | null | undefined, "conversas:ver")).toBe(false);
      expect(permissionsOf(role as string | null | undefined)).toEqual([]);
    }
  });

  it("diz quem pode receber uma conversa transferida", () => {
    expect(teamRolesWith("conversas:atender").sort()).toEqual(["ADMIN", "AGENT", "OWNER"]);
  });
});

describe("recusa no servidor", () => {
  beforeEach(() => auth.mockReset());
  const as = (teamRole: string) => auth.mockResolvedValue({ user: { id: "u-1", tenantId: "t-1", role: "OWNER", teamRole } });

  it("Atendente que chama a action de configurar agente recebe 'sem permissão', sem tocar no banco", async () => {
    as("AGENT");
    const { renameAgent } = await import("@/app/(dashboard)/agentes/actions");
    await expect(renameAgent("agente-1", "Novo nome")).rejects.toThrow(PermissionDeniedError);
    await expect(renameAgent("agente-1", "Novo nome")).rejects.toThrow("Sem permissão para esta ação.");
  }, 60_000); // o módulo de agentes é grande: a primeira importação leva alguns segundos

  it("Visualizador não responde conversa; Atendente responde", async () => {
    as("VIEWER");
    await expect(requirePermission("conversas:atender")).rejects.toThrow(PermissionDeniedError);
    as("AGENT");
    await expect(requirePermission("conversas:atender")).resolves.toMatchObject({ tenantId: "t-1", member: { teamRole: "AGENT" } });
  });

  it("tela sem permissão é 404 (a área não existe para a pessoa)", async () => {
    as("AGENT");
    await expect(requirePagePermission("integracoes:gerenciar")).rejects.toThrow("NEXT_NOT_FOUND");
    as("ADMIN");
    await expect(requirePagePermission("integracoes:gerenciar")).resolves.toMatchObject({ member: { teamRole: "ADMIN" } });
  });

  it("Admin não mexe em plano e cobrança; Dono mexe", async () => {
    as("ADMIN");
    await expect(requirePermission("conta:gerenciar")).rejects.toThrow(PermissionDeniedError);
    as("OWNER");
    await expect(requirePermission("conta:gerenciar")).resolves.toBeTruthy();
  });
});
