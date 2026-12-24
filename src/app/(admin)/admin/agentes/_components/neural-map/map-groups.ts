import type { NeuralCategoryId, NeuralNode } from "@/modules/agent-intelligence/types";

export type MapGroupId = "brain" | "knowledge" | "action" | "link";

/** A cor diz o papel da parte. `stage` é a cor sobre o palco escuro do mapa; `css` acompanha o tema da lista. */
export const MAP_GROUPS: Record<MapGroupId, { label: string; stage: string; css: string; categories: NeuralCategoryId[] }> = {
  brain: { label: "Como pensa", stage: "#8b7cf8", css: "var(--chart-1)", categories: ["core", "personality", "objectives", "rules"] },
  knowledge: { label: "O que sabe", stage: "#0d9e80", css: "var(--chart-3)", categories: ["memories", "company_knowledge", "knowledge", "sources", "learnings"] },
  link: { label: "Conexões", stage: "#aeb6c6", css: "var(--chart-muted)", categories: ["evolution", "relationships", "integrations"] },
  action: { label: "O que faz", stage: "#d97706", css: "var(--chart-2)", categories: ["tools", "flows"] },
};

export const GROUP_IDS = Object.keys(MAP_GROUPS) as MapGroupId[];

export const GROUP_OF = Object.fromEntries(
  GROUP_IDS.flatMap((id) => MAP_GROUPS[id].categories.map((category) => [category, id])),
) as Record<NeuralCategoryId, MapGroupId>;

const ATTENTION = new Set(["open", "failed", "error", "disconnected", "pending_qr"]);

/** Dúvida sem resposta, documento que falhou ou conexão caída: algo que alguém precisa resolver. */
export const needsAttention = (node: Pick<NeuralNode, "status">) => ATTENTION.has(node.status ?? "");
