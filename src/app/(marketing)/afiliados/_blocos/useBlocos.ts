import { useCallback, useEffect, useRef, useState } from "react";
import { observaTela } from "../../_components/observaTela";
import { criaLaco, type Laco } from "../../_components/webgl/laco";
import { criaMira } from "../../_components/webgl/mira";
import type { Quadro } from "./blocos";
import type { Camera } from "./camera";
import { criaCena, type Tom } from "./cena";

export type Direcao = {
  /** Anda no tempo e diz o que desenhar. `segue` = ainda há o que mexer. */
  anda: (dt: number) => Quadro & { segue: boolean };
  /** A câmera de cada quadro, para quem escreve por cima da cena. */
  aoFilmar?: (camera: Camera, quadro: Quadro) => void;
};

/** "espera" até o primeiro quadro; "parada" quando o aparelho não monta a cena. */
export type Situacao = "espera" | "viva" | "parada";

/** Longe disto da tela, a cena nem é criada: a página abre sem pagar pelo que ninguém viu. */
const PERTO = "300px";

function liga(canvas: HTMLCanvasElement, tom: Tom, direcao: Direcao, avisa: (situacao: Situacao) => void) {
  const cena = criaCena(canvas, tom);
  if (!cena) {
    avisa("parada");
    return null;
  }
  const giro: [number, number] = [0, 0];
  const laco = criaLaco(canvas, {
    estado: cena.estado,
    aoDesenhar: () => avisa("viva"),
    aoFalhar: () => avisa("parada"),
    desenha(dt) {
      const segue = 1 - Math.exp(-dt * 5);
      giro[0] += (mira.alvo[0] - giro[0]) * segue;
      giro[1] += (mira.alvo[1] - giro[1]) * segue;
      const quadro = direcao.anda(dt);
      const camera = cena.desenha(quadro, giro);
      direcao.aoFilmar?.(camera, quadro);
      return quadro.segue || Math.abs(mira.alvo[0] - giro[0]) + Math.abs(mira.alvo[1] - giro[1]) > 0.001;
    },
  });
  const mira = criaMira(canvas, [0.22, 0.1], laco.pede);
  return {
    laco,
    destroi() {
      laco.destroi();
      mira.destroi();
      cena.destroi();
    },
  };
}

/** Liga uma cena de blocos ao canvas. Enquanto não estiver "viva", vale a imagem parada de quem chama. */
export function useBlocos(tom: Tom, direcao: Direcao | null) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const laco = useRef<Laco | null>(null);
  const [situacao, setSituacao] = useState<Situacao>("espera");

  useEffect(() => {
    const el = canvas.current;
    if (!el || !direcao) return;
    let ligada: ReturnType<typeof liga> = null;
    const monta = () => {
      ligada = liga(el, tom, direcao, setSituacao);
      laco.current = ligada?.laco ?? null;
    };
    const desmonta = () => {
      ligada?.destroi();
      ligada = null;
      laco.current = null;
    };
    const paraDeObservar = observaTela(
      el,
      ({ isIntersecting }) => {
        if (!isIntersecting) return;
        paraDeObservar();
        monta();
      },
      { rootMargin: PERTO },
    );
    // O celular pode tomar a placa de vídeo da aba que foi para o fundo. Na volta, a cena é refeita.
    const aoPerder = (evento: Event) => {
      evento.preventDefault();
      desmonta();
      setSituacao("parada");
    };
    el.addEventListener("webglcontextlost", aoPerder);
    el.addEventListener("webglcontextrestored", monta);
    return () => {
      paraDeObservar();
      el.removeEventListener("webglcontextlost", aoPerder);
      el.removeEventListener("webglcontextrestored", monta);
      desmonta();
      setSituacao("espera");
    };
  }, [direcao, tom]);

  const acorda = useCallback(() => laco.current?.acorda(), []);
  return { canvas, situacao, acorda };
}
