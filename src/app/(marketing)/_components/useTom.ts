import { useEffect, useState } from "react";

/** Altura, a partir do topo da tela, em que o menu lê a cor da seção que está atrás dele. */
const LINHA_DO_MENU = 32;

/**
 * O menu está sobre uma seção clara? As seções da home dizem o próprio tom em
 * `data-tom`, e a jornada muda o dela no meio. Página sem `data-tom` é escura.
 */
export function useSobreClaro(pathname: string | null) {
  const [claro, setClaro] = useState(false);

  useEffect(() => {
    const secoes = Array.from(document.querySelectorAll<HTMLElement>("[data-tom]"));
    let raf = 0;
    const ler = () => {
      raf = 0;
      const atras = secoes.find((secao) => {
        const { top, bottom } = secao.getBoundingClientRect();
        return top <= LINHA_DO_MENU && bottom > LINHA_DO_MENU;
      });
      setClaro(atras?.dataset.tom === "dia");
    };
    const pede = () => {
      if (!raf) raf = requestAnimationFrame(ler);
    };

    pede();
    const troca = new MutationObserver(pede);
    secoes.forEach((secao) => troca.observe(secao, { attributes: true, attributeFilter: ["data-tom"] }));
    window.addEventListener("scroll", pede, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      troca.disconnect();
      window.removeEventListener("scroll", pede);
    };
  }, [pathname]);

  return claro;
}
