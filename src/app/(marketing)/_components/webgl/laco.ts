import { observaTela } from "../observaTela";
import { criaEscala } from "./escala";
import type { EstadoDaCena } from "./programa";

export type Laco = {
  /** Pede mais um quadro. Fora da tela não faz nada: o laço volta sozinho. */
  pede: () => void;
  /** Volta de uma pausa: o tempo parado não conta como movimento. */
  acorda: () => void;
  naTela: () => boolean;
  destroi: () => void;
};

type Opcoes = {
  estado: () => EstadoDaCena;
  /** Desenha um quadro e devolve `true` enquanto houver o que mexer. */
  desenha: (dt: number) => boolean;
  /** Primeiro quadro pronto: é a hora de trocar a imagem parada pelo canvas. */
  aoDesenhar: () => void;
  /** O aparelho não conseguiu montar a cena: a imagem parada fica. */
  aoFalhar?: () => void;
};

/**
 * Laço de desenho de um canvas. Só roda enquanto há o que mexer E o canvas está na
 * tela, com a aba visível: cena parada não gasta nenhum quadro.
 */
export function criaLaco(canvas: HTMLCanvasElement, { estado, desenha, aoDesenhar, aoFalhar }: Opcoes): Laco {
  const escala = criaEscala();
  let antes = 0;
  let raf = 0;
  let visivel = false;
  let desenhou = false;

  function ajusta() {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * escala.valor()));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * escala.valor()));
  }

  function quadro(agora: number) {
    raf = 0;
    const situacao = estado();
    if (situacao !== "pronta") {
      if (situacao === "compilando") pede();
      else aoFalhar?.();
      return;
    }
    const ms = antes ? agora - antes : 16;
    antes = agora;
    if (escala.mede(ms)) ajusta();
    const segue = desenha(Math.min(0.05, ms / 1000));
    if (!desenhou) {
      desenhou = true;
      aoDesenhar();
    }
    if (segue) pede();
    else antes = 0;
  }

  function pede() {
    if (!raf && visivel && !document.hidden) raf = requestAnimationFrame(quadro);
  }
  function acorda() {
    antes = 0;
    pede();
  }

  const tamanho = new ResizeObserver(() => {
    ajusta();
    pede();
  });
  tamanho.observe(canvas);
  const paraDeObservar = observaTela(canvas, ({ isIntersecting }) => {
    visivel = isIntersecting;
    if (visivel) acorda();
  });
  document.addEventListener("visibilitychange", acorda);

  return {
    pede,
    acorda,
    naTela: () => visivel,
    destroi() {
      cancelAnimationFrame(raf);
      visivel = false;
      tamanho.disconnect();
      paraDeObservar();
      document.removeEventListener("visibilitychange", acorda);
    },
  };
}
