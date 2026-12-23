import type { PromptLayers } from "./types";

/**
 * Junta as camadas na ordem 1, 2, 3, 5, 6, 7, 8. As camadas 4 (fatos) e 9 (momento)
 * são do motor e entram a cada turno. Quando duas camadas se contradizem, vale:
 * segurança, fatos da empresa, escolhas do agente e, por último, o conhecimento do ramo.
 */
export function assemblePrompt(layers: PromptLayers): string {
  const steps = layers.conduzir.map((step, index) => `${index + 1}. ${step}`).join("\n");
  const examples = layers.exemplos.map((item) => `Pessoa: ${item.pessoa}\nVocê: ${item.agente}`).join("\n\n");
  return [
    `# Quem você é\n${layers.quemE}`,
    `# Sua missão\n${layers.missao}`,
    `# Como o ramo funciona\n${layers.conhecimento}`,
    `# Como conduzir\n${steps}\nAntes de responder, confira: estou respondendo ao que a pessoa perguntou? Estou usando só fatos da empresa? Devo chamar alguém?`,
    `# Exemplos\n${examples}`,
    `# Limites\n${layers.limites}`,
    `# Formato\n${layers.formato}`,
  ].join("\n\n");
}
