/** Câmera que enquadra: diga o que precisa caber e onde na tela, e ela se ajeita. */

export type Ponto = readonly [number, number, number];
export type Caixa = { min: Ponto; max: Ponto };

/** Parte da tela onde a cena cabe, em frações, com a origem no alto à esquerda. */
export type Moldura = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Para onde vai a sobra quando as proporções não batem: 0 = esquerda ou alto, 1 = direita ou chão. */
  sobraX?: number;
  sobraY?: number;
};

export type Olhar = {
  /** Giro em torno da cena e altura do olhar, em radianos. */
  guinada: number;
  arfagem: number;
  /** Distância em raios da cena: maior achata a perspectiva. */
  distancia: number;
};

export type Camera = { matriz: Float32Array; olho: Ponto };

const escalar = (a: Ponto, b: Ponto) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vetorial = (a: Ponto, b: Ponto): Ponto => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function unitario(a: Ponto): Ponto {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}

export function cantos({ min, max }: Caixa): Ponto[] {
  return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [
    i & 1 ? max[0] : min[0],
    i & 2 ? max[1] : min[1],
    i & 4 ? max[2] : min[2],
  ]);
}

/** Leva uma caixa na direção da outra, um quadro por vez: a câmera acompanha sem solavanco. */
export function aproxima(agora: Caixa, alvo: Caixa, dt: number): Caixa {
  const k = 1 - Math.exp(-dt * 5);
  return { min: combina(agora.min, 1 - k, alvo.min, k), max: combina(agora.max, 1 - k, alvo.max, k) };
}

/** Quanto falta para uma caixa ser a outra, no canto que está mais longe. */
export const distanciaEntre = (a: Caixa, b: Caixa) =>
  Math.max(...a.min.map((v, i) => Math.abs(v - b.min[i])), ...a.max.map((v, i) => Math.abs(v - b.max[i])));

/** Direita, alto e frente de quem olha na direção `frente`. */
function base(frente: Ponto): [Ponto, Ponto, Ponto] {
  const direita = unitario(vetorial(frente, [0, 1, 0]));
  return [direita, vetorial(direita, frente), frente];
}

/** Linhas viram colunas: é a ordem que o WebGL lê. */
function monta(linhas: readonly (readonly [Ponto, number])[]) {
  const m = new Float32Array(16);
  linhas.forEach(([eixo, soma], i) => {
    m[i] = eixo[0];
    m[4 + i] = eixo[1];
    m[8 + i] = eixo[2];
    m[12 + i] = soma;
  });
  return m;
}

const combina = (a: Ponto, ka: number, b: Ponto, kb: number): Ponto => [
  a[0] * ka + b[0] * kb,
  a[1] * ka + b[1] * kb,
  a[2] * ka + b[2] * kb,
];

/**
 * Olha para a caixa e recorta a imagem para ela preencher a moldura. O recorte não
 * muda a perspectiva, então a conta é exata, sem procurar a distância certa.
 */
export function enquadra(caixa: Caixa, olhar: Olhar, moldura: Moldura, proporcao: number): Camera {
  const { min, max } = caixa;
  const centro: Ponto = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const raio = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  const { guinada, arfagem, distancia } = olhar;
  const volta: Ponto = [
    Math.sin(guinada) * Math.cos(arfagem),
    Math.sin(arfagem),
    Math.cos(guinada) * Math.cos(arfagem),
  ];
  const olho = combina(centro, 1, volta, raio * distancia);
  const [direita, alto, frente] = base(combina(volta, -1, volta, 0));

  let [xMin, xMax, yMin, yMax, perto, longe] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, 0];
  for (const canto of cantos(caixa)) {
    const d = combina(canto, 1, olho, -1);
    const fundo = escalar(d, frente);
    const x = escalar(d, direita) / fundo;
    const y = escalar(d, alto) / fundo;
    [xMin, xMax, yMin, yMax] = [Math.min(xMin, x), Math.max(xMax, x), Math.min(yMin, y), Math.max(yMax, y)];
    [perto, longe] = [Math.min(perto, fundo), Math.max(longe, fundo)];
  }

  const { x0, y0, x1, y1, sobraX = 0.5, sobraY = 0.5 } = moldura;
  const largura = 2 * (x1 - x0);
  const altura = 2 * (y1 - y0);
  const zoom = Math.min(largura / (xMax - xMin), altura / ((yMax - yMin) * proporcao));
  const zoomY = zoom * proporcao;
  const tx = 2 * x0 - 1 + (largura - zoom * (xMax - xMin)) * sobraX - zoom * xMin;
  const ty = 1 - 2 * y0 - (altura - zoomY * (yMax - yMin)) * sobraY - zoomY * yMax;

  // O chão passa da caixa: o corte de perto e o de longe ganham folga.
  const [n, f] = [perto * 0.4, longe * 3];
  const linhas = [
    [combina(direita, zoom, frente, tx), 0],
    [combina(alto, zoomY, frente, ty), 0],
    [combina(frente, (f + n) / (f - n), frente, 0), (-2 * f * n) / (f - n)],
    [frente, 0],
  ] as const;
  return { matriz: monta(linhas.map(([eixo, soma]) => [eixo, soma - escalar(olho, eixo)])), olho };
}

/** Vista de cima ou da luz, sem perspectiva, que cobre a caixa inteira. */
export function cobre(caixa: Caixa, frente: Ponto): Float32Array {
  const [direita, alto, fundo] = base(unitario(frente));
  const linhas = [direita, alto, fundo].map((eixo): [Ponto, number] => {
    const valores = cantos(caixa).map((canto) => escalar(canto, eixo));
    const [a, b] = [Math.min(...valores), Math.max(...valores)];
    return [combina(eixo, 2 / (b - a), eixo, 0), -(a + b) / (b - a)];
  });
  return monta([...linhas, [[0, 0, 0], 1]]);
}

/** Onde um ponto da cena cai na tela, em frações, com a origem no alto à esquerda. */
export function naTela({ matriz: m }: Camera, [x, y, z]: Ponto): [number, number] {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return [
    0.5 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w / 2,
    0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w / 2,
  ];
}
