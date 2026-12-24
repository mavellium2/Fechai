/** Contas do tambor 3D da jornada. Puras, para dar para testar sem navegador. */

/** Graus entre uma face e a próxima: seis momentos, seis faces. */
export const GRAUS_POR_FACE = 60;

/** Trecho da rolagem em que a face fica parada de frente, antes e depois do giro. */
const DESCANSO = 0.24;

const limita = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Posição contínua (0 a total-1) de uma linha de leitura dentro da lista de momentos. */
export function posicaoNaLista(linha: number, topo: number, altura: number, total: number) {
  if (altura <= 0) return 0;
  return limita(((linha - topo) / altura) * total - 0.5, 0, total - 1);
}

/** Transforma a posição contínua em degraus: a face para, gira rápido e para de novo. */
export function patamar(posicao: number) {
  const base = Math.floor(posicao);
  const k = limita((posicao - base - DESCANSO) / (1 - 2 * DESCANSO), 0, 1);
  return base + k * k * (3 - 2 * k);
}
