import { criaLaco } from "../../_components/webgl/laco";
import { criaMira } from "../../_components/webgl/mira";
import { criaCena } from "./cena";

export type EstadoSinal = "digitando" | "pronto";

export type Motor = {
  vai: (estado: EstadoSinal) => void;
  destroi: () => void;
};

export const ZOOM = 7;
/** Giro de repouso do check: de três quartos, para o volume aparecer. */
export const GIRO_CHECK: [number, number] = [-0.3, 0.03];
const FORMA_S = 0.95;
const DESFAZ_S = 0.5;

/** Leva o objeto de "digitando" a "pronto". Com o check formado e o ponteiro parado, nada é desenhado. */
export function criaMotor(canvas: HTMLCanvasElement, aoDesenhar: () => void): Motor | null {
  const cena = criaCena(canvas);
  if (!cena) return null;

  const giro: [number, number] = [0, 0];
  let alvo = 0;
  let morfo = 0;
  let segundos = 0;

  const destino = (eixo: 0 | 1) => GIRO_CHECK[eixo] * morfo + mira.alvo[eixo];
  const parado = () =>
    alvo === 1 && morfo === 1 && Math.abs(destino(0) - giro[0]) + Math.abs(destino(1) - giro[1]) < 0.002;

  const laco = criaLaco(canvas, {
    estado: cena.estado,
    aoDesenhar,
    desenha(dt) {
      segundos += dt;
      const passo = dt / (alvo ? FORMA_S : DESFAZ_S);
      morfo = alvo > morfo ? Math.min(alvo, morfo + passo) : Math.max(alvo, morfo - passo);
      const segue = 1 - Math.exp(-dt * 6);
      giro[0] += (destino(0) - giro[0]) * segue;
      giro[1] += (destino(1) - giro[1]) * segue;
      cena.desenha({ morfo, segundos, giro, zoom: ZOOM });
      return !parado();
    },
  });
  const mira = criaMira(canvas, [-0.7, 0.36], laco.pede);

  return {
    vai(estado) {
      if (estado === "digitando" && alvo === 1) segundos = 0;
      alvo = estado === "pronto" ? 1 : 0;
      laco.acorda();
    },
    destroi() {
      laco.destroi();
      mira.destroi();
      cena.destroi();
    },
  };
}
