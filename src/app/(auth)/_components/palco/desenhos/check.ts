import { LADO } from "../../../../(marketing)/_components/blocos/blocos";
import { monta, PASSO, type Desenho } from "./base";

/** O check da marca, com três blocos de fundo. */
export function doCheck(): Desenho {
  const traco = [[0, 3], [0, 2], [1, 2], [1, 1], [2, 1], [2, 0]];
  for (let i = 0; i < 6; i++) traco.push([3 + i, i], [3 + i, i + 1]);
  const blocos = traco.flatMap(([coluna, linha]) =>
    [-1, 0, 1].map((fundo) => ({ x: (coluna - 4) * PASSO, y: linha * PASSO, z: fundo * PASSO, coral: 1 })),
  );
  const [lado, fundo] = [4 * PASSO + LADO / 2, PASSO + LADO / 2];
  // A caixa é menor que ele: a base e a ponta ocupam o lugar que os balões deixaram.
  const caixa = { min: [-lado, 0.7, -fundo], max: [lado, 6 * PASSO + LADO - 0.4, fundo] } as const;
  return monta(blocos, { caixa, brasa: [0, 0, lado, LADO / 2] });
}
