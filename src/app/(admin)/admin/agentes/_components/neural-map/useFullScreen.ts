"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * O bloco cobre a janela por CSS e o navegador entra em tela cheia com a página toda. Assim os menus, que são
 * desenhados fora do bloco, continuam aparecendo, e no iPhone, que não tem tela cheia, ainda sobra a janela inteira.
 */
export function useFullScreen() {
  const [full, setFull] = useState(false);

  const enter = useCallback(() => {
    setFull(true);
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);
  const exit = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!full) return;
    const onChange = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [full]);
  // Sair da tela do mapa com a tela cheia ligada deixaria o navegador preso nela.
  useEffect(() => () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); }, []);

  return { full, enter, exit };
}
