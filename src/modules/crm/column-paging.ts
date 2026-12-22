/**
 * Paginação das colunas do quadro (CRM de leads e funis de oportunidades).
 * Sem acesso ao banco: usado pelo servidor e pelo navegador.
 */

/** Card que saiu de uma coluna nesta tela. A identidade muda a cada movimento. */
export type CardDeparture = { id: string; from: string };

/**
 * Tira da lista já carregada da coluna o card que saiu dela. O primeiro lote
 * volta do servidor atualizado; os lotes de "Carregar mais" ficam só na tela
 * e precisam deste corte para o card não continuar na etapa anterior.
 */
export function pruneDeparted<T extends { id: string }>(cards: T[], departure: CardDeparture | null, columnId: string): T[] {
  if (!departure || departure.from !== columnId) return cards;
  return cards.some(({ id }) => id === departure.id) ? cards.filter(({ id }) => id !== departure.id) : cards;
}

/**
 * Lote seguinte ao cursor. A busca pede um a mais e sem `skip`: quando o card
 * do cursor saiu da coluna, ele não volta na consulta, e pular a primeira linha
 * esconderia outro lead.
 */
export function pageAfterCursor<T extends { id: string }>(rows: T[], cursor: string, size: number) {
  const page = rows.filter(({ id }) => id !== cursor).slice(0, size);
  return { rows: page, cursor: page.length === size ? page[page.length - 1].id : null };
}
