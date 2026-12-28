import { rotuloDe } from "../impressos";
import { monta, UMA_LINHA, type Desenho } from "./base";

/** A cabeça: lado, e onde ela começa. */
const [CABECA, PESCOCO] = [2.3, 2.5];
const TOPO = PESCOCO + CABECA;
const ORELHA = CABECA / 2 + 0.16;

const FONE = [
  { x: 0, y: TOPO + 0.03, largura: 2 * ORELHA + 0.28, altura: 0.28, fundo: 0.7 },
  ...[-ORELHA, ORELHA].flatMap((x) => [
    { x, y: PESCOCO + 1.2, largura: 0.28, altura: TOPO - PESCOCO - 1.17, fundo: 0.7 },
    { x: x * 1.07, y: PESCOCO + 0.55, largura: 0.5, altura: 1.15, fundo: 1.15 },
  ]),
  // A haste sai do ouvido e o microfone fica na altura da boca.
  { x: ORELHA * 1.07, y: PESCOCO + 0.52, z: 0.95, largura: 0.17, altura: 0.17, fundo: 1.3 },
  { x: ORELHA * 0.82, y: PESCOCO + 0.45, z: 1.55, largura: 0.75, altura: 0.3, fundo: 0.3 },
].map((parte) => ({ ...parte, coral: 1 }));

/**
 * Alguém da equipe, de fone e crachá: a mesma pessoa da lista, vista de perto. `mao` diz para
 * que lado ela acena, de −1 a 1.
 */
export function doAtendente(nome: string, mao: number): Desenho {
  // A franja cai para um lado, e o cabelo desce por trás das orelhas.
  const cabelo = [
    { x: 0, y: TOPO - 0.5, largura: CABECA + 0.14, altura: 0.56, fundo: CABECA + 0.14 },
    { x: -0.42, y: TOPO - 0.78, z: 0.5, largura: CABECA - 0.7, altura: 0.5, fundo: CABECA / 2 + 0.26 },
    { x: 0, y: PESCOCO + 0.35, z: -0.55, largura: CABECA + 0.14, altura: 1.6, fundo: CABECA / 2 + 0.1 },
  ].map((parte) => ({ ...parte, clarao: -0.72 }));
  const corpo = [
    { x: 0, largura: 4, altura: 2.3, fundo: 2, rotulo: rotuloDe(nome) },
    { x: 0, y: PESCOCO, largura: CABECA, altura: CABECA, fundo: CABECA, rotulo: rotuloDe("rosto"), clarao: 0.2 },
  ];
  const braco = [
    { x: -2.6, y: 1.15, z: 0.2, largura: 0.72, altura: 1.5, fundo: 0.8 },
    { x: -2.8 + mao * 0.5, y: 2.8, z: 0.2, largura: 0.8, altura: 0.95, fundo: 0.6, quem: "mao", clarao: 0.2 },
  ];
  return monta([...corpo, ...cabelo, ...FONE, ...braco], {
    olhar: { guinada: 0.34, arfagem: 0.13, distancia: 2.6 },
    caixa: { min: [-3.2, 0, -1], max: [2.4, TOPO + 0.31, 1] },
    alto: UMA_LINHA,
    flutua: 0.5,
  });
}
