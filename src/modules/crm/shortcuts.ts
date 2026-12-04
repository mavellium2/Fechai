/**
 * Teclado do CRM: o que cada tecla pede e a lista que a ajuda mostra. Sem DOM,
 * para o mapa ser testável; quem decide se a tecla vale na hora é
 * `useCrmShortcuts`.
 */
export type CrmShortcut =
  | "undo" | "redo" | "search" | "filters" | "create" | "help"
  | "move" | "remove" | "up" | "down" | "left" | "right";

export type CrmKeyPress = {
  key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean;
  /** AltGr, que o navegador informa como Ctrl+Alt: em alguns teclados é como se digita "/" e "?". */
  altGraph?: boolean;
};

const SINGLE_KEY: Record<string, CrmShortcut> = {
  "/": "search", "?": "help", f: "filters", n: "create", m: "move", delete: "remove",
  arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right",
};

/** `null`: a tecla não é do CRM e segue para o navegador. */
export function matchCrmShortcut({ key: pressed, ctrlKey, metaKey, altKey, shiftKey, altGraph }: CrmKeyPress): CrmShortcut | null {
  const key = pressed.toLowerCase();
  if (altGraph) return key === "/" || key === "?" ? SINGLE_KEY[key] : null;
  if (altKey) return null;
  if (ctrlKey || metaKey) {
    if (key === "z") return shiftKey ? "redo" : "undo";
    // ⌘Y no Mac é o histórico do navegador.
    return key === "y" && !metaKey && !shiftKey ? "redo" : null;
  }
  // Shift com seta ou Delete é seleção ou atalho do navegador.
  if (shiftKey && (key === "delete" || key.startsWith("arrow"))) return null;
  return SINGLE_KEY[key] ?? null;
}

/** `Mod` é Ctrl no Windows e no Linux e ⌘ no Mac. */
export function crmKeyLabel(keys: string, mac: boolean) {
  return mac ? keys.replace("Mod+", "⌘").replace("Shift+", "⇧") : keys.replace("Mod+", "Ctrl+");
}

type HelpItem = { action: string; keys: string[]; /** Só para quem pode alterar o quadro. */ write?: boolean };

export const CRM_SHORTCUT_HELP: { title: string; hint?: string; items: HelpItem[] }[] = [
  { title: "No quadro", items: [
    { action: "Buscar lead", keys: ["/"] },
    { action: "Abrir ou fechar os filtros", keys: ["F"] },
    { action: "Adicionar lead", keys: ["N"], write: true },
    { action: "Desfazer movimentação", keys: ["Mod+Z"], write: true },
    { action: "Refazer movimentação", keys: ["Mod+Shift+Z", "Ctrl+Y"], write: true },
    { action: "Mostrar esta lista", keys: ["?"] },
  ] },
  { title: "Com um card selecionado", hint: "A seta para baixo entra no primeiro card.", items: [
    { action: "Card de cima ou de baixo", keys: ["↑", "↓"] },
    { action: "Coluna ao lado", keys: ["←", "→"] },
    { action: "Abrir a ficha", keys: ["Enter"] },
    { action: "Mover o lead", keys: ["M"], write: true },
    { action: "Excluir o lead (pede confirmação)", keys: ["Delete"], write: true },
  ] },
  { title: "Em campos e janelas", items: [
    { action: "Fechar a janela ou os filtros, limpar a busca", keys: ["Esc"] },
    { action: "Confirmar a movimentação", keys: ["Mod+Enter"], write: true },
  ] },
];
