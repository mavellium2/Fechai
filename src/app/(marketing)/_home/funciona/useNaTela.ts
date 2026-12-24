import { useEffect, useState, type RefObject } from "react";

/** O elemento está (pelo menos pela metade) na tela? */
export function useNaTela(alvo: RefObject<HTMLElement | null>, quanto = 0.5) {
  const [naTela, setNaTela] = useState(false);

  useEffect(() => {
    const el = alvo.current;
    if (!el) return;
    const observador = new IntersectionObserver(([entrada]) => setNaTela(entrada.isIntersecting), {
      threshold: quanto,
    });
    observador.observe(el);
    return () => observador.disconnect();
  }, [alvo, quanto]);

  return naTela;
}
