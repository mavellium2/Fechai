import { nextTierFor } from "@/modules/affiliates/config";
import { LADO } from "../../_components/blocos/blocos";
import type { Caixa } from "../../_components/blocos/camera";

/** Até onde o simulador vai: um pouco além do último nível. */
export const MAXIMO_DE_CLIENTES = 120;

type Vaga = { x: number; z: number };
type Tabuleiro = { ate: number; colunas: [number, number]; linhas: [number, number] };

/**
 * Um tabuleiro por nível. Encheu, sobe de nível: 5 clientes formam um "mais", 25 fecham
 * um quadrado de 5, 100 um de 10, e dali em diante o tabuleiro ganha mais duas fileiras.
 */
const TABULEIROS: readonly Tabuleiro[] = [
  { ate: 5, colunas: [-1, 1], linhas: [-1, 1] },
  { ate: 25, colunas: [-2, 2], linhas: [-2, 2] },
  { ate: 100, colunas: [-4, 5], linhas: [-4, 5] },
  { ate: MAXIMO_DE_CLIENTES, colunas: [-5, 6], linhas: [-4, 5] },
];

const longe = ({ x, z }: Vaga) => Math.hypot(x, z);

function lugaresDo({ colunas, linhas }: Tabuleiro) {
  const lugares: Vaga[] = [];
  for (let x = colunas[0]; x <= colunas[1]; x++) for (let z = linhas[0]; z <= linhas[1]; z++) lugares.push({ x, z });
  return lugares.sort((a, b) => longe(a) - longe(b) || Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
}

/** Os lugares na ordem em que são ocupados: do centro para fora, sem passar do tabuleiro da vez. */
export const VAGAS: readonly Vaga[] = TABULEIROS.reduce<Vaga[]>((vagas, tabuleiro) => {
  const livres = lugaresDo(tabuleiro).filter(({ x, z }) => !vagas.some((vaga) => vaga.x === x && vaga.z === z));
  return [...vagas, ...livres.slice(0, tabuleiro.ate - vagas.length)];
}, []);

/** Quantos lugares aparecem no chão: até onde começa o próximo nível. */
export const lugaresAMostra = (clientes: number) => nextTierFor(clientes)?.tier.minSales ?? MAXIMO_DE_CLIENTES;

/** O que a câmera enquadra: o tabuleiro da vez, com a altura dos blocos. Só muda de nível em nível. */
export function caixaDaCarteira(clientes: number, altura: number): Caixa {
  const { colunas, linhas } = TABULEIROS.find(({ ate }) => ate >= lugaresAMostra(clientes)) ?? TABULEIROS[0];
  const meio = LADO / 2;
  return {
    min: [colunas[0] - meio, 0, linhas[0] - meio],
    max: [colunas[1] + meio, Math.max(altura, 0.4), linhas[1] + meio],
  };
}
