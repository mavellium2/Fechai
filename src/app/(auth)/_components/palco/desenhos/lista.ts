import { rotuloDe } from "../impressos";
import { monta, type Desenho } from "./base";

const [POR_FILA, FILAS] = [9, 4];
/** Quem responde, na ordem: fila e posição nela. */
const RESPONDEM = [[0, 2], [1, 6], [0, 7], [2, 1], [1, 3], [3, 5]];

/** Uma lista de contatos em pé. A mensagem passa por eles, e quem responde fica em coral. */
export function daLista({ entregue, respostas }: { entregue: boolean; respostas: number }): Desenho {
  const pessoas = Array.from({ length: FILAS * POR_FILA }, (_, i) => {
    const [fila, vez] = [Math.floor(i / POR_FILA), i % POR_FILA];
    const respondeu = RESPONDEM.slice(0, respostas).some(([f, v]) => f === fila && v === vez);
    // Ninguém tem a mesma altura.
    const altura = 0.72 + 0.05 * ((i * 7) % 5);
    const comum = {
      x: (vez - (POR_FILA - 1) / 2) * 1.24 + (fila % 2 ? 0.31 : -0.31),
      z: ((FILAS - 1) / 2 - fila) * 2,
      coral: respondeu ? 1 : 0,
      // Um pouco mais claros depois da mensagem: a cabeça também muda, e pula junto com o corpo.
      clarao: entregue ? 0.08 : 0,
      linha: fila,
    };
    return [
      { ...comum, largura: 0.82, altura, fundo: 0.5, rotulo: entregue ? rotuloDe("entregue") : 0 },
      { ...comum, y: altura + 0.05, largura: 0.52, altura: 0.52, fundo: 0.52 },
    ];
  }).flat();
  return monta(pessoas, {
    olhar: { guinada: 0.36, arfagem: 0.5, distancia: 2.3 },
    flutua: 0,
    // A luz fica no meio deles: até a borda, o chão viraria um tapete laranja.
    brasa: [0, 0, 3.6, 1.7],
    atraso: entregue && !respostas ? ({ coluna, linha }) => coluna * 0.075 + linha * 0.05 : undefined,
  });
}
