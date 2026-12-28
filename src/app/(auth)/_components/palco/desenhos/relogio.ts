import { LADO } from "../../../../(marketing)/_components/blocos/blocos";
import { monta, PASSO, type Desenho } from "./base";

/** Cada algarismo em 3 colunas por 5 linhas, de cima para baixo. */
const ALGARISMOS = [
  "111101101101111",
  "010110010010111",
  "111001111100111",
  "111001111001111",
  "101101111001001",
  "111100111001111",
  "111100111101111",
  "111001001001001",
  "111101111101111",
  "111101111001111",
];

/** Centro da primeira coluna de cada algarismo. Os dois-pontos ficam no zero. */
const INICIOS = [-6.77, -3.32, 1.48, 4.93];
const LATERAL = INICIOS[3] + 2 * PASSO + LADO / 2;

/** Uma hora no formato "21:47". */
export function daHora(hora: string): Desenho {
  const numeros = [...hora.replace(":", "")].map(Number);
  const blocos = numeros.flatMap((numero, posicao) =>
    [...ALGARISMOS[numero]].flatMap((cheio, i) =>
      cheio === "1" ? [{ x: INICIOS[posicao] + (i % 3) * PASSO, y: (4 - Math.floor(i / 3)) * PASSO }] : [],
    ),
  );
  const doisPontos = [1, 3].map((linha) => ({ x: 0, y: linha * PASSO, coral: 1 }));
  // A caixa é a mesma em qualquer hora: 11:11 não aproxima a câmera.
  const caixa = {
    min: [-LATERAL, 0, -LADO / 2],
    max: [LATERAL, 4 * PASSO + LADO, LADO / 2],
  } as const;
  return monta([...blocos, ...doisPontos], { caixa });
}
