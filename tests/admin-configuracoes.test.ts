import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), profile: vi.fn(), requireSuperadmin: vi.fn() }));

vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("@/lib/session", () => ({ requireSuperadmin: mocks.requireSuperadmin }));
vi.mock("@/app/(security)/configuracoes/seguranca/access", () => ({
  securityActor: mocks.actor, readSecurityProfile: mocks.profile,
}));
vi.mock("@/app/(security)/configuracoes/seguranca/ActiveTotp", () => ({ ActiveTotp: () => null }));
vi.mock("@/app/(security)/configuracoes/seguranca/TotpSetup", () => ({ TotpSetup: () => null }));

import AdminSettingsPage from "@/app/(admin)/admin/configuracoes/page";
import { ADMIN_SETTINGS_GROUPS } from "@/app/(admin)/admin/configuracoes/sections";
import SecurityPage from "@/app/(security)/configuracoes/seguranca/page";
import nextConfig from "../next.config";

const ADMIN = path.join(process.cwd(), "src/app/(admin)");
const items = ADMIN_SETTINGS_GROUPS.flatMap((group) => [...group.items]);
const pageFile = (href: string) => path.join(ADMIN, href, "page.tsx");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.profile.mockResolvedValue({
    role: "SUPERADMIN", teamRole: "OWNER", extraPermissions: [], totpSecretCiphertext: null,
    totpRecoveryHashes: [], tenant: { requireTotp: false },
  });
});

describe("Configurações do admin", () => {
  it("reúne verificação, modelos de IA e histórico em telas que existem e exigem superadmin", () => {
    expect(items.map((item) => item.label)).toEqual(["Verificação em duas etapas", "Modelos de IA", "Histórico de atividades"]);
    for (const item of items) {
      // O nome curto é o começo do nome completo, que o leitor de tela anuncia.
      expect(item.label.startsWith(item.short), item.label).toBe(true);
      expect(existsSync(pageFile(item.href)), item.href).toBe(true);
      expect(readFileSync(pageFile(item.href), "utf8")).toContain("await requireSuperadmin()");
    }
  });

  it("abre na primeira seção, depois de conferir o acesso", async () => {
    await expect(AdminSettingsPage()).rejects.toThrow("REDIRECT /admin/configuracoes/seguranca");
    expect(mocks.requireSuperadmin).toHaveBeenCalledOnce();
  });

  it("não aceita a sessão de suporte na área", async () => {
    mocks.requireSuperadmin.mockRejectedValue(new Error("REDIRECT /admin/suporte"));
    await expect(AdminSettingsPage()).rejects.toThrow("REDIRECT /admin/suporte");
    expect(readFileSync(path.join(ADMIN, "admin/configuracoes/layout.tsx"), "utf8")).not.toContain("allowSupport");
  });

  it("leva os endereços antigos às telas novas", async () => {
    const redirects = await nextConfig.redirects!();
    for (const [source, destination] of [
      ["/admin/ia", "/admin/configuracoes/modelos-de-ia"],
      ["/admin/logs", "/admin/configuracoes/historico"],
    ]) {
      expect(redirects).toContainEqual({ source, destination, permanent: false });
      expect(existsSync(pageFile(source))).toBe(false);
    }
  });
});

describe("tela avulsa de verificação", () => {
  it("leva o superadmin conectado às Configurações do painel", async () => {
    mocks.actor.mockResolvedValue({ enrollment: false });
    await expect(SecurityPage()).rejects.toThrow("REDIRECT /admin/configuracoes/seguranca");
  });

  it("não desvia quem está ativando durante o login, que ainda não tem sessão", async () => {
    mocks.actor.mockResolvedValue({ enrollment: true });
    await expect(SecurityPage()).resolves.toBeTruthy();
  });

  it("continua atendendo a equipe das clínicas", async () => {
    mocks.actor.mockResolvedValue({ enrollment: false });
    mocks.profile.mockResolvedValue({ ...(await mocks.profile()), role: "OWNER" });
    await expect(SecurityPage()).resolves.toBeTruthy();
  });
});
