import { enquadra, type Caixa, type Camera, type Moldura, type Olhar } from "./camera";

/** Largura e fundo de um bloco. O vizinho fica a 1 de distância. */
export const LADO = 0.86;

/** Números por bloco: centro (3), metade do tamanho (3), coral, clarão, vaga e o que está impresso nele. */
export const CAMPOS = 10;

export type Bloco = {
  x: number;
  z: number;
  /** Onde ele se apoia. */
  y: number;
  altura: number;
  /** 0 = iris, 1 = coral. */
  coral?: number;
  /** Luz própria, de 0 a 1, para chamar o olho por um instante. Abaixo de zero, escurece. */
  clarao?: number;
  /** 1 = lugar vazio, desenhado como uma marca no chão. */
  vaga?: number;
  lado?: number;
  /** Só quando não é igual ao lado: um cartão é largo e fino. */
  fundo?: number;
  /** O que está impresso na frente: a posição na folha de rótulos, a partir de 1, e a força da tinta. */
  rotulo?: number;
  forca?: number;
};

export function escreve(destino: Float32Array, i: number, bloco: Bloco) {
  const { x, y, z, altura, coral = 0, clarao = 0, vaga = 0, lado = LADO, fundo = lado, rotulo = 0, forca = 1 } = bloco;
  // A posição e a força viajam juntas: a parte inteira e a decimal do mesmo número.
  const impresso = rotulo && forca > 0.01 ? rotulo + 0.99 * limita(forca) : 0;
  destino.set([x, y + altura / 2, z, lado / 2, altura / 2, fundo / 2, coral, clarao, vaga, impresso], i * CAMPOS);
}

/** O que a câmera enquadra, de onde olha e em que parte da tela cabe. */
export type Vista = { caixa: Caixa; olhar: Olhar; moldura: Moldura };

/** Tudo o que a cena precisa para desenhar um quadro. */
export type Quadro = {
  blocos: Float32Array;
  total: number;
  /** Depende da proporção da tela: deitada e em pé pedem distâncias diferentes. */
  vista: (proporcao: number) => Vista;
  /** Quantos meses já têm o número no chão. 0 = sem números. */
  meses: number;
  /** Retângulo do chão que brilha em coral: centro e metade do tamanho. De dia não aparece. */
  brasa?: readonly [x: number, z: number, meiaLargura: number, meioFundo: number];
  /** Quanto há de bloco no ar, de 0 a 1. A sombra suave supõe que cada pilha vai até o chão, e aqui ela alivia. */
  flutua?: number;
};

export function filma({ caixa, olhar, moldura }: Vista, proporcao: number, giro = [0, 0]): Camera {
  return enquadra(
    caixa,
    { ...olhar, guinada: olhar.guinada + giro[0], arfagem: olhar.arfagem + giro[1] },
    moldura,
    proporcao,
  );
}

export const limita = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const entre = (a: number, b: number, k: number) => a + (b - a) * k;
/** Passa um pouco do ponto e volta: é o que dá peso ao movimento. */
export function comImpulso(x: number) {
  const k = limita(x) - 1;
  return 1 + 2.4 * k ** 3 + 1.4 * k ** 2;
}
