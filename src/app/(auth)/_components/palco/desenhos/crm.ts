import { COLUNAS as ETAPAS } from "../../../../(marketing)/_home/crm/pessoas";
import { rotuloDe } from "../impressos";
import { monta, type Desenho } from "./base";

const [LARGURA, COLUNA, ALTURA, LINHA] = [2.5, 2.82, 0.84, 0.98];
/** Quem já está no quadro, por etapa. Nomes fictícios. */
const NO_QUADRO = [["Bento", "Nina", "Gil"], ["Téo", "Ana"], ["Rui"], ["Iara", "Davi"]];
/** Quem escreve depois: ocupa o lugar que o contato da vez deixa. */
const NOVA = "Sara";
const LINHAS = 4;

/** O quadro de vendas com as etapas da página inicial. O cartão coral é o contato da vez. */
export function doQuadro(contato: string, etapa: number): Desenho {
  const xDa = (coluna: number) => (coluna - (ETAPAS.length - 1) / 2) * COLUNA;
  const cartao = (nome: string, coluna: number, linha: number) => ({
    x: xDa(coluna),
    y: (LINHAS - 1 - linha) * LINHA,
    largura: LARGURA,
    altura: ALTURA,
    fundo: 0.46,
    rotulo: rotuloDe(nome),
    quem: nome,
  });
  const cabecalho = ETAPAS.map((nome, coluna) => ({
    x: xDa(coluna),
    y: LINHAS * LINHA + 0.06,
    largura: LARGURA,
    altura: 0.64,
    fundo: 0.3,
    clarao: -0.62,
    rotulo: rotuloDe(nome),
  }));
  const parados = NO_QUADRO.flatMap((nomes, coluna) => nomes.map((nome, linha) => cartao(nome, coluna, linha)));
  // Ele entra no fim da coluna: ninguém precisa abrir espaço, e o olho segue um cartão só.
  const daVez = { ...cartao(contato, etapa, NO_QUADRO[etapa].length), z: 0.3, coral: 1 };
  const nova = etapa ? [cartao(NOVA, 0, LINHAS - 1)] : [];
  const lado = xDa(ETAPAS.length - 1) + LARGURA / 2;
  return monta([...cabecalho, ...parados, ...nova, daVez], {
    // Sobra um pouco em cima para o pulo de quem digita.
    alto: 0.7,
    // A câmera não se mexe quando o cartão anda.
    caixa: { min: [-lado, 0, -0.23], max: [lado, LINHAS * LINHA + 0.7, 0.53] },
    // Quase nada encosta no chão: a luz é mais estreita que o quadro.
    brasa: [0, 0, lado * 0.8, 0.05],
    // Dali em diante só um cartão anda, e ele sai na hora.
    atraso: etapa ? () => 0 : undefined,
  });
}
