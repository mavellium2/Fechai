import { LADO, limita, type Quadro } from "../../../../(marketing)/_components/blocos/blocos";
import type { Caixa, Olhar } from "../../../../(marketing)/_components/blocos/camera";

/** O lugar de um bloco em um desenho: onde ele se apoia, o tamanho e a aparência. */
export type Lugar = {
  x: number;
  y: number;
  z: number;
  largura: number;
  altura: number;
  fundo: number;
  /** 0 = iris, 1 = coral. */
  coral: number;
  /** Acima de zero clareia, abaixo escurece. */
  clarao: number;
  /** O que está impresso na frente. 0 = nada. */
  rotulo: number;
  /** Quem é, quando o olho precisa seguir o mesmo bloco de um lugar para outro. */
  quem?: string;
  /** A vez dele nos movimentos: da esquerda para a direita e de baixo para cima. */
  coluna: number;
  linha: number;
};

export type Desenho = {
  lugares: Lugar[];
  /** O que a câmera enquadra, e de onde olha. */
  caixa: Caixa;
  olhar: Olhar;
  /** Quanto do lugar do balão de cima sobra para o desenho: 1 quando a cena não tem nenhum. */
  alto?: number;
  /** De 0 a 1: quanto dele está no ar. */
  flutua: number;
  brasa: NonNullable<Quadro["brasa"]>;
  /** Quanto cada bloco espera antes de sair. */
  atraso?: (lugar: Lugar) => number;
};

/** O balão de cima tem uma linha só. */
export const UMA_LINHA = 0.25;

/** Do centro de um bloco ao do vizinho. Bem juntos, o desenho se lê de longe. */
export const PASSO = 0.92;
/** Os movimentos dividem qualquer desenho no mesmo número de colunas. */
export const COLUNAS = 13;

/** Um pouco de lado e quase na altura dos olhos: vale para tudo o que é parede. */
export const DE_LADO: Olhar = { guinada: 0.36, arfagem: 0.16, distancia: 2.6 };

const COMUM = { y: 0, z: 0, largura: LADO, altura: LADO, fundo: LADO, coral: 0, clarao: 0, rotulo: 0 };
type Rascunho = { x: number } & Partial<Omit<Lugar, "coluna">>;

function medida(lugares: Omit<Lugar, "coluna">[]): Caixa {
  const lados = (de: (lugar: Omit<Lugar, "coluna">) => [number, number]) => {
    const pares = lugares.map(de);
    return [Math.min(...pares.map(([a]) => a)), Math.max(...pares.map(([, b]) => b))];
  };
  const [x0, x1] = lados(({ x, largura }) => [x - largura / 2, x + largura / 2]);
  const [y0, y1] = lados(({ y, altura }) => [y, y + altura]);
  const [z0, z1] = lados(({ z, fundo }) => [z - fundo / 2, z + fundo / 2]);
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}

/** Completa os blocos e mede o desenho. `caixa` só é preciso quando a câmera não deve seguir a medida. */
export function monta(rascunhos: Rascunho[], jeito: Partial<Omit<Desenho, "lugares">> = {}): Desenho {
  const lugares = rascunhos.map((rascunho) => ({ ...COMUM, linha: (rascunho.y ?? 0) / PASSO, ...rascunho }));
  const { caixa = medida(lugares) } = jeito;
  const [{ min }, { max }] = [caixa, caixa];
  return {
    olhar: DE_LADO,
    flutua: 1,
    // A luz coral sai do chão, debaixo do desenho inteiro.
    brasa: [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2, (max[0] - min[0]) / 2, (max[2] - min[2]) / 2],
    ...jeito,
    caixa,
    lugares: lugares.map((lugar) => ({
      ...lugar,
      coluna: Math.round(limita((lugar.x - min[0]) / (max[0] - min[0])) * (COLUNAS - 1)),
    })),
  };
}

export const distancia = (a: Lugar, b: Lugar) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const iguais = (a: Lugar, b: Lugar, nomes: readonly ("largura" | "altura" | "fundo" | "coral" | "clarao" | "rotulo")[]) =>
  nomes.every((nome) => Math.abs(a[nome] - b[nome]) < 0.01);
export const mesmaMedida = (a: Lugar, b: Lugar) => iguais(a, b, ["largura", "altura", "fundo"]);
export const mesmoLugar = (a: Lugar, b: Lugar) =>
  distancia(a, b) < 0.01 && mesmaMedida(a, b) && iguais(a, b, ["coral", "clarao", "rotulo"]);

const maisPerto = <T,>(opcoes: T[], quanto: (opcao: T) => number) =>
  opcoes.reduce((melhor, opcao) => (quanto(opcao) < quanto(melhor) ? opcao : melhor));

/**
 * Para onde vai cada bloco quando o desenho muda. Quem tem nome segue o próprio nome, quem está
 * em um lugar que continua não se mexe, e cada lugar novo chama o bloco livre mais próximo. Os
 * que sobram dividem um lugar.
 */
export function realoca(atuais: Lugar[], novos: Lugar[]): Lugar[] {
  const destinos: Lugar[] = [];
  const livres = new Set(atuais.keys());
  const manda = (i: number, lugar: Lugar) => {
    destinos[i] = lugar;
    livres.delete(i);
  };
  const oMesmo = (atual: Lugar, novo: Lugar) => (novo.quem ? atual.quem === novo.quem : mesmoLugar(atual, novo));
  const faltam = novos.filter((lugar) => {
    const i = atuais.findIndex((atual, indice) => livres.has(indice) && oMesmo(atual, lugar));
    if (i >= 0) manda(i, lugar);
    return i < 0;
  });
  for (const lugar of faltam) manda(maisPerto([...livres], (i) => distancia(atuais[i], lugar)), lugar);
  for (const i of [...livres]) {
    manda(i, novos.find((novo) => oMesmo(atuais[i], novo)) ?? maisPerto(novos, (lugar) => distancia(atuais[i], lugar)));
  }
  return destinos;
}
