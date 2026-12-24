import { useSyncExternalStore } from "react";

const PEDIDO = "(prefers-reduced-motion: reduce)";

const assina = (avisa: () => void) => {
  const midia = window.matchMedia(PEDIDO);
  midia.addEventListener("change", avisa);
  return () => midia.removeEventListener("change", avisa);
};

/**
 * A pessoa pediu menos movimento? Na hidratação responde "não", igual ao servidor, e
 * corrige logo depois. O `useReducedMotion` do Motion já responde na primeira
 * renderização, e o HTML deixaria de bater com o que veio pronto.
 */
export function useCalmo() {
  return useSyncExternalStore(
    assina,
    () => window.matchMedia(PEDIDO).matches,
    () => false,
  );
}
