/**
 * Leva o foco ao card vizinho no quadro. Sem card selecionado, a seta para baixo
 * entra pelo primeiro. Colunas vazias ou escondidas (celular) são puladas.
 * Devolve `false` quando a tecla não é do quadro.
 */
export function focusCrmCard(board: HTMLElement | null, card: Element | null, direction: "up" | "down" | "left" | "right") {
  const columns = Array.from(board?.querySelectorAll("[data-crm-column]") ?? [])
    .map((column) => Array.from(column.querySelectorAll<HTMLAnchorElement>("[data-crm-card] a")))
    .filter((links) => links[0]?.getClientRects().length);
  if (!card) {
    if (direction !== "down" || !columns.length) return false;
    columns[0][0].focus();
    return true;
  }
  const column = columns.findIndex((links) => links.some((link) => card.contains(link)));
  if (column < 0) return false;
  const row = columns[column].findIndex((link) => card.contains(link));
  if (direction === "up" || direction === "down") {
    columns[column][row + (direction === "up" ? -1 : 1)]?.focus();
  } else {
    const side = columns[column + (direction === "left" ? -1 : 1)];
    side?.[Math.min(row, side.length - 1)].focus();
  }
  return true;
}
