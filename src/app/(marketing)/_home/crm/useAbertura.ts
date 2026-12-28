import { useEffect, useState, type RefObject } from "react";
import { observaTela } from "../../_components/observaTela";
import { useCalmo } from "../../_components/useCalmo";

/** As mensagens ainda não viraram fichas. */
export const SOLTAS = -1;
/** Voo das mensagens até as colunas, e o intervalo entre um acontecimento e o seguinte. */
export const VOO = 1500;
export const PASSO = 420;

/** Centro de cada mensagem solta, em fração do quadro, e o quanto ela está torta. */
const LUGARES = [
  { x: 0.25, y: 0.26, giro: -7 },
  { x: 0.46, y: 0.17, giro: 4 },
  { x: 0.68, y: 0.3, giro: 7 },
  { x: 0.32, y: 0.64, giro: 6 },
  { x: 0.5, y: 0.47, giro: -3 },
  { x: 0.71, y: 0.67, giro: -6 },
] as const;

/**
 * Leva cada cartão para o lugar da mensagem solta, sem deixar nenhuma sair do quadro.
 * `offset*` ignora transformações: serve mesmo com um cartão a caminho da coluna.
 */
function espalha(quadro: HTMLElement) {
  const { offsetWidth: largura, offsetHeight: altura } = quadro;
  quadro.querySelectorAll<HTMLElement>(".crm-carta").forEach((carta, i) => {
    const { x, y, giro } = LUGARES[i % LUGARES.length];
    const folga = (carta.querySelector<HTMLElement>(".crm-bolha")?.offsetWidth ?? 0) / 2 + 12;
    const centro = Math.min(largura - folga, Math.max(folga, x * largura));
    carta.style.setProperty("--x", `${centro - carta.offsetLeft - carta.offsetWidth / 2}px`);
    carta.style.setProperty("--y", `${y * altura - carta.offsetTop - carta.offsetHeight / 2}px`);
    carta.style.setProperty("--giro", `${giro}deg`);
  });
}

/**
 * Abertura do quadro: as mensagens soltas viram fichas e a estreia anda até a coluna dela.
 * Acontece uma vez, quando o quadro chega à tela, e dura menos de cinco segundos.
 *
 * Devolve quantos acontecimentos já foram escritos. Do servidor, sem JavaScript e com menos
 * movimento vem tudo pronto.
 */
export function useAbertura(quadro: RefObject<HTMLElement | null>, total: number) {
  const calmo = useCalmo();
  const [passo, setPasso] = useState(total);

  useEffect(() => {
    const el = quadro.current;
    if (!el || calmo) return;
    let armada = false;
    const paraDeObservar = observaTela(
      el,
      ({ isIntersecting, boundingClientRect }) => {
        // Só desmonta o que ainda não foi visto: quem já passou por ele encontra tudo no lugar.
        if (!isIntersecting && !armada && boundingClientRect.top > 0) {
          armada = true;
          setPasso(SOLTAS);
        } else if (isIntersecting) {
          paraDeObservar();
          if (armada) setPasso(0);
        }
      },
      // Uma linha na metade da tela, e não uma fração do quadro: serve até com o celular deitado.
      { rootMargin: "0px 0px -45% 0px" },
    );
    return paraDeObservar;
  }, [quadro, calmo]);

  useEffect(() => {
    const el = quadro.current;
    if (passo !== SOLTAS || !el) return;
    const observador = new ResizeObserver(() => espalha(el));
    observador.observe(el);
    return () => observador.disconnect();
  }, [quadro, passo]);

  useEffect(() => {
    if (passo === SOLTAS || passo >= total) return;
    const id = setTimeout(() => setPasso(passo + 1), passo === 0 ? VOO : PASSO);
    return () => clearTimeout(id);
  }, [passo, total]);

  return { passo: calmo ? total : passo, termina: () => setPasso(total) };
}
