/**
 * Roda dentro do Chrome aberto por `scripts/landing-imagens.ts`: monta as cenas 3D do site
 * público com o código da página e devolve a foto de cada pose.
 */
import type { EstadoDaCena } from "../../src/app/(marketing)/_components/webgl/programa";
import { criaCena as criaCenaDoSinal, type Quadro as QuadroDoSinal } from "../../src/app/(marketing)/_home/sinal/cena";
import { GIRO_CHECK, ZOOM } from "../../src/app/(marketing)/_home/sinal/motor";
import type { Quadro as QuadroDeBlocos } from "../../src/app/(marketing)/_components/blocos/blocos";
import { criaCena as criaCenaDeBlocos, type Tom } from "../../src/app/(marketing)/_components/blocos/cena";
import { DURACAO_S, escadaEm, PARTIDA_S, primeiroBlocoEm } from "../../src/app/(marketing)/afiliados/_blocos/escada";
import { criaMostruario } from "../../src/app/(marketing)/afiliados/_blocos/mostruario";
import { CARTEIRA_INICIAL } from "../../src/app/(marketing)/afiliados/conteudo";

type Cena = { estado: () => EstadoDaCena; desenha: () => unknown };
type Monta = (tela: HTMLCanvasElement) => Cena | null;

const sinal =
  (quadro: QuadroDoSinal): Monta =>
  (tela) => {
    const cena = criaCenaDoSinal(tela);
    return cena && { estado: cena.estado, desenha: () => cena.desenha(quadro) };
  };

const blocos =
  (tom: Tom, quadro: QuadroDeBlocos): Monta =>
  (tela) => {
    const cena = criaCenaDeBlocos(tela, tom);
    return cena && { estado: cena.estado, desenha: () => cena.desenha(quadro) };
  };

function carteiraInicial() {
  const mostruario = criaMostruario(CARTEIRA_INICIAL);
  mostruario.muda(CARTEIRA_INICIAL);
  mostruario.salta();
  return mostruario.anda(0);
}

const POSES = {
  digitando: sinal({ morfo: 0, segundos: 0.95, giro: [0, 0], zoom: ZOOM }),
  check: sinal({ morfo: 1, segundos: 0, giro: GIRO_CHECK, zoom: ZOOM }),
  escadaNoInicio: blocos("noite", escadaEm(PARTIDA_S)),
  escadaPronta: blocos("noite", escadaEm(DURACAO_S)),
  umBloco: blocos("noite", primeiroBlocoEm(PARTIDA_S)),
  carteira: blocos("dia", carteiraInicial()),
};

export type Foto = {
  pose: keyof typeof POSES;
  largura: number;
  altura: number;
  /** Quantas vezes a cena é maior que a foto: desenhar grande e reduzir alisa as bordas. */
  escala: number;
  tipo: string;
};

function tela(largura: number, altura: number) {
  return Object.assign(document.createElement("canvas"), { width: Math.round(largura), height: Math.round(altura) });
}

async function foto({ pose, largura, altura, escala, tipo }: Foto) {
  const grande = tela(largura * escala, altura * escala);
  const cena = POSES[pose](grande);
  if (!cena) throw new Error("Sem WebGL2 neste navegador.");
  while (cena.estado() === "compilando") await new Promise(requestAnimationFrame);
  if (cena.estado() === "falhou") throw new Error("O shader não compilou.");
  cena.desenha();
  const copia = tela(largura, altura);
  const pincel = copia.getContext("2d")!;
  pincel.imageSmoothingQuality = "high";
  pincel.drawImage(grande, 0, 0, largura, altura);
  return copia.toDataURL(tipo, 0.86).split(",")[1];
}

declare global {
  interface Window {
    foto: typeof foto;
  }
}
window.foto = foto;
