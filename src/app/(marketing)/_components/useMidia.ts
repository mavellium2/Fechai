import { useCallback, useSyncExternalStore } from "react";

/** A tela atende a este pedido de CSS? Na hidratação responde "não", igual ao servidor, e corrige logo depois. */
export function useMidia(pedido: string) {
  const assina = useCallback(
    (avisa: () => void) => {
      const midia = window.matchMedia(pedido);
      midia.addEventListener("change", avisa);
      return () => midia.removeEventListener("change", avisa);
    },
    [pedido],
  );
  return useSyncExternalStore(
    assina,
    () => window.matchMedia(pedido).matches,
    () => false,
  );
}
