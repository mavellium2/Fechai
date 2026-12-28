import { MAXIMO_DE_CLIENTES } from "./_blocos/carteira";
import { NIVEIS } from "./conteudo";

/**
 * A régua do simulador. Cada nível ocupa a mesma largura, e não a mesma quantidade de
 * clientes: em uma escala comum, os dois primeiros caberiam em um quinto dela.
 */
const MARCAS = [...NIVEIS.map(({ de }) => de), MAXIMO_DE_CLIENTES];
const FAIXAS = NIVEIS.length;

/** De 0 a 1 na régua para quantos clientes. */
export function clientesEm(posicao: number) {
  const p = Math.min(1, Math.max(0, posicao)) * FAIXAS;
  const faixa = Math.min(FAIXAS - 1, Math.floor(p));
  return Math.round(MARCAS[faixa] + (p - faixa) * (MARCAS[faixa + 1] - MARCAS[faixa]));
}

/** De quantos clientes para 0 a 1 na régua. */
export function posicaoDe(clientes: number) {
  const faixa = MARCAS.findLastIndex((marca, i) => i < FAIXAS && clientes >= marca);
  return (faixa + (clientes - MARCAS[faixa]) / (MARCAS[faixa + 1] - MARCAS[faixa])) / FAIXAS;
}
