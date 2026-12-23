// "Como este agente pensa": o que a tela recebe. Só tipos e funções puras (usado por componente "use client").
export type ThinkVersion = { version: number; label: string; createdAt: string; current: boolean; source: "construtora" | "padrao" };
export type Thinking =
  | { ok: true; summary: string[]; fullText: string; needsRebuild: boolean; versions: ThinkVersion[] }
  | { ok: false; reason: "not_built" | "unavailable" };

/** O resumo da construtora vem em texto corrido: cada linha vira um item. */
export function summaryLines(resumo: string): string[] {
  return resumo.split(/\n+/).map((line) => line.replace(/^\s*[-•]\s*/, "").trim()).filter(Boolean);
}

export function versionLabel(version: number, source: ThinkVersion["source"]): string {
  return source === "padrao" ? `Versão ${version} (instruções padrão)` : `Versão ${version}`;
}
