import { CAMPOS, entre, escreve, limita, type Quadro } from "../../../(marketing)/_components/blocos/blocos";
import { aproxima, distanciaEntre, type Caixa, type Moldura } from "../../../(marketing)/_components/blocos/camera";
import type { Aviso } from "./avisos";
import { distancia, mesmaMedida, mesmoLugar, PASSO, realoca, type Desenho, type Lugar } from "./desenhos/base";
import { arco, criaRitmo } from "./ritmo";

/** O bastante para o desenho que mais pede blocos. Quem sobra divide o lugar com outro. */
export const PECAS = 76;

const QUEDA_S = 0.62;
const VOO_S = 0.65;
const ALTURA_DA_QUEDA = 3.4;

/** Um bloco e a viagem dele: `p` vai de 0, na partida, a 1, no lugar. */
type Peca = { lugar: Lugar; de: Lugar; jeito: "cai" | "voa" | "desliza"; espera: number; p: number };

const suave = (x: number) => x * x * (3 - 2 * x);

/** Cai do alto, encosta e quica uma vez. */
function naQueda({ lugar, p }: Peca): Lugar {
  const chegada = 0.72;
  const falta = 1 - limita(p / chegada) ** 2;
  const cheio = limita(p * 4);
  return {
    ...lugar,
    y: lugar.y + falta * ALTURA_DA_QUEDA + 0.16 * arco((p - chegada) / (1 - chegada)),
    largura: lugar.largura * cheio,
    altura: lugar.altura * cheio,
    fundo: lugar.fundo * cheio,
  };
}

/**
 * Sai da parede na direção de quem olha, anda e encaixa: assim nenhum bloco atravessa outro.
 * Quem só muda de aparência dá um pulo no lugar.
 */
function noVoo({ lugar, de, p, jeito }: Peca): Lugar {
  const k = suave(p);
  const meio = (nome: "x" | "y" | "z" | "largura" | "altura" | "fundo" | "coral" | "clarao") => entre(de[nome], lugar[nome], k);
  const volta = jeito === "voa" ? arco(p) : 0;
  const longe = limita(distancia(de, lugar) / PASSO);
  // Quem vai virar outra coisa encolhe no caminho, e a troca de cena não vira um amontoado.
  const cheio = mesmaMedida(de, lugar) ? 1 : 1 - 0.5 * volta;
  return {
    ...lugar,
    x: meio("x"),
    y: meio("y") + entre(0.5, 0.4, longe) * volta,
    z: meio("z") + 1.7 * longe * volta,
    largura: meio("largura") * cheio,
    altura: meio("altura") * cheio,
    fundo: meio("fundo") * cheio,
    coral: meio("coral"),
    clarao: meio("clarao") + 0.35 * longe * volta,
    rotulo: p < 0.5 ? de.rotulo : lugar.rotulo,
  };
}

const ondeEsta = (peca: Peca) => (peca.jeito === "cai" ? naQueda(peca) : noVoo(peca));
/** O texto some no começo da viagem e o novo aparece no fim. */
const tintaDe = ({ de, lugar, p }: Peca) => (de.rotulo === lugar.rotulo ? 1 : limita(Math.abs(p - 0.5) * 6 - 1));

/** Todos no alto, cada um esperando a vez: da esquerda para a direita, de baixo para cima. */
const noAlto = ({ lugares }: Desenho): Peca[] =>
  Array.from({ length: PECAS }, (_, i) => {
    const lugar = lugares[i % lugares.length];
    const espera = lugar.coluna * 0.07 + lugar.linha * 0.06 + lugar.coral * 0.5;
    return { lugar, de: lugar, espera, p: 0, jeito: "cai" };
  });

/** O mesmo bloco, aqui perto: é um gesto, e ele vai em linha reta, na hora. */
const gesto = (de: Lugar, para: Lugar) => !!para.quem && de.quem === para.quem && distancia(de, para) < 1.2;

/** Os mesmos blocos a caminho de outro desenho. Quem já está no lugar certo fica. */
function aCaminho(pecas: Peca[], { lugares, atraso = ({ coluna }) => coluna * 0.03 }: Desenho): Peca[] {
  const destinos = realoca(pecas.map(({ lugar }) => lugar), lugares);
  return pecas.map((peca, i) => {
    const lugar = destinos[i];
    if (mesmoLugar(peca.lugar, lugar)) return { ...peca, lugar };
    const partida = { lugar, de: ondeEsta(peca), p: 0 };
    return gesto(peca.lugar, lugar)
      ? { ...partida, espera: 0, jeito: "desliza" }
      : { ...partida, espera: atraso(lugar), jeito: "voa" };
  });
}

/** A caixa do desenho com quem ainda está chegando dentro: a câmera só se aproxima quando ninguém mais sobra. */
function comQuemChega({ min, max }: Caixa, pecas: Peca[]): Caixa {
  const [a, b] = [[...min], [...max]];
  for (const { de, lugar, p, jeito } of pecas) {
    if (p === 1 || jeito === "desliza") continue;
    const k = suave(p);
    const meio = (nome: "x" | "y" | "z" | "largura" | "altura" | "fundo") => entre(de[nome], lugar[nome], k);
    const [largura, fundo] = [meio("largura") / 2, meio("fundo") / 2];
    const [x, y, z] = [meio("x"), meio("y"), meio("z")];
    [x - largura, y, z - fundo].forEach((v, eixo) => (a[eixo] = Math.min(a[eixo], v)));
    [x + largura, y + meio("altura"), z + fundo].forEach((v, eixo) => (b[eixo] = Math.max(b[eixo], v)));
  }
  return { min: [a[0], a[1], a[2]], max: [b[0], b[1], b[2]] };
}

type Vista = { caixa: Caixa; numeros: number[] };

/** O que a câmera e o chão acompanham aos poucos, fora a caixa. */
const numerosDe = ({ olhar, flutua, brasa, alto = 0 }: Desenho) => [
  olhar.guinada, olhar.arfagem, olhar.distancia, flutua, ...brasa, alto,
];

/** Os blocos do painel: caem no primeiro desenho e depois são sempre os mesmos, de cena em cena. */
export function criaElenco() {
  const blocos = new Float32Array(PECAS * CAMPOS);
  const ritmo = criaRitmo();
  let pecas: Peca[] = [];
  let aviso: Aviso = "livre";
  let alvo: Desenho | null = null;
  let agora: Vista = { caixa: { min: [-1, 0, -1], max: [1, 1, 1] }, numeros: [] };
  let moldura: Moldura = { x0: 0, y0: 0, x1: 1, y1: 1 };
  let teto = 0;

  const chega = (desenho: Desenho) => (agora = { caixa: desenho.caixa, numeros: numerosDe(desenho) });

  function escrevePeca(peca: Peca, i: number) {
    const { x, y, z, largura, altura, fundo, coral, clarao, rotulo } = ondeEsta(peca);
    const extra = ritmo.em(peca.lugar);
    escreve(blocos, i, {
      x: x + extra.x,
      y: y + extra.y,
      z,
      altura,
      lado: largura,
      fundo,
      coral,
      clarao: clarao + extra.clarao,
      rotulo,
      forca: tintaDe(peca),
    });
  }

  /** A câmera segue o desenho. Devolve `true` enquanto não chega. */
  function acompanha(desenho: Desenho, dt: number) {
    const caixa = comQuemChega(desenho.caixa, pecas);
    const destino = numerosDe(desenho);
    const k = 1 - Math.exp(-dt * 5);
    agora = { caixa: aproxima(agora.caixa, caixa, dt), numeros: agora.numeros.map((v, i) => entre(v, destino[i], k)) };
    return distanciaEntre(agora.caixa, caixa) > 0.004 || agora.numeros.some((v, i) => Math.abs(v - destino[i]) > 0.002);
  }

  function anda(dt: number): Quadro & { segue: boolean } {
    let segue = ritmo.anda(dt, aviso === "espera");
    let total = 0;
    for (const peca of pecas) {
      if (peca.espera > 0) peca.espera -= dt;
      else peca.p = limita(peca.p + dt / (peca.jeito === "cai" ? QUEDA_S : VOO_S));
      segue ||= peca.p < 1;
      if (peca.jeito !== "cai" || peca.p > 0) escrevePeca(peca, total++);
    }
    if (alvo && acompanha(alvo, dt)) segue = true;
    const [guinada, arfagem, distancia, flutua, x, z, meiaLargura, meioFundo, sobe] = agora.numeros;
    const vista = {
      caixa: agora.caixa,
      olhar: { guinada, arfagem, distancia },
      moldura: { ...moldura, y0: entre(moldura.y0, teto, sobe) },
    };
    return { blocos, total, meses: 0, brasa: [x, z, meiaLargura, meioFundo], flutua, vista: () => vista, segue };
  }

  return {
    anda,
    tecla: ritmo.tecla,
    forma(desenho: Desenho) {
      alvo = desenho;
      // Aba aberta em segundo plano: se ninguém caiu ainda, cai já no desenho certo.
      const comeco = pecas.every(({ jeito, p }) => jeito === "cai" && p === 0);
      pecas = comeco ? noAlto(desenho) : aCaminho(pecas, desenho);
      if (comeco) chega(desenho);
    },
    /** O que o formulário ao lado provoca. */
    avisa(novo: Aviso) {
      if (novo === "erro" && aviso === "espera") ritmo.treme();
      aviso = novo;
    },
    /** A parte da tela onde o desenho cabe, e até onde ele sobe quando não há balão em cima. */
    cabe(nova: Moldura, novoTeto: number) {
      moldura = nova;
      teto = novoTeto;
    },
    /** Vai direto ao fim, para quem pediu menos movimento. */
    salta() {
      pecas = pecas.map((peca) => ({ ...peca, espera: 0, p: 1 }));
      if (alvo) chega(alvo);
    },
  };
}
