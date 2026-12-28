import { useEffect, useState, type RefObject } from "react";
import { observaTela } from "../observaTela";

/** O elemento está (pelo menos pela metade) na tela? */
export function useNaTela(alvo: RefObject<HTMLElement | null>, quanto = 0.5) {
  const [naTela, setNaTela] = useState(false);

  useEffect(() => {
    const el = alvo.current;
    if (!el) return;
    return observaTela(el, ({ isIntersecting }) => setNaTela(isIntersecting), { threshold: quanto });
  }, [alvo, quanto]);

  return naTela;
}
