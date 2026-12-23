import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";

const ROOT = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("quem cria agentes", () => {
  it("só dono e administrador têm agentes:configurar", () => {
    expect(PERMISSIONS["agentes:configurar"]).toBeTruthy();
    expect(hasPermission("OWNER", "agentes:configurar")).toBe(true);
    expect(hasPermission("ADMIN", "agentes:configurar")).toBe(true);
    expect(hasPermission("AGENT", "agentes:configurar")).toBe(false);
    expect(hasPermission("VIEWER", "agentes:configurar")).toBe(false);
  });
});

describe("autorização das telas e actions do fluxo de criar agente", () => {
  const actions = read("src/app/(dashboard)/agentes/criar-actions.ts");
  const names = [...actions.matchAll(/^export async function (\w+)/gm)].map((m) => m[1]);

  it("encontrou as quatro actions", () => {
    expect(names).toEqual(["startNewAgentAction", "startCopyAgentAction", "activateAgentAction", "saveDraftAction"]);
  });

  for (const name of names) {
    it(`${name} confere a permissão e que o agente é da conta`, () => {
      const start = actions.indexOf(`export async function ${name}`);
      const body = actions.slice(start, actions.indexOf("\nexport async function", start + 1) === -1 ? undefined : actions.indexOf("\nexport async function", start + 1));
      // `requireAgent` = requirePermission("agentes:configurar") + getAgentOwned (testado em autorizacao.test.ts).
      expect(/requirePermission\("agentes:configurar"\)|requireAgent\(/.test(body)).toBe(true);
    });
  }

  it("a ativação não usa o tenant do cliente: vem da sessão", () => {
    expect(actions).not.toMatch(/tenantId:\s*(formData|input)/);
  });

  it("as páginas conferem a permissão e a posse do agente", () => {
    for (const file of ["src/app/(dashboard)/agentes/[id]/criar/page.tsx", "src/app/(dashboard)/agentes/[id]/pensa/page.tsx"]) {
      const src = read(file);
      expect(src, file).toContain('requirePagePermission("agentes:configurar")');
      expect(src, file).toContain("getAgentOwned(tenantId");
      expect(src, file).toContain("notFound()");
    }
  });

  it("voltar a uma versão passa pela porteira de /agentes", () => {
    const src = read("src/app/(dashboard)/agentes/[id]/pensa/pensa-actions.ts");
    expect(src).toContain("requireAgent(agentId)");
  });

  it("o prompt nunca é editável na tela: só leitura", () => {
    const view = read("src/app/(dashboard)/agentes/[id]/pensa/ThinkView.tsx");
    expect(view).not.toMatch(/<textarea|contentEditable/i);
    expect(view).toContain("Ver instruções completas");
    expect(view).toContain("Voltar a esta versão");
  });
});
