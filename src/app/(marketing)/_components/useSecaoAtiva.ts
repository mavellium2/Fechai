import { useEffect, useState } from "react";

/** Scrollspy: id da seção que cruza o meio da tela. `chave` muda quando a página muda. */
export function useSecaoAtiva(ids: readonly string[], chave: string | null) {
  const [ativa, setAtiva] = useState<string | null>(null);

  /**
   * Troca de rota zera o destaque: as seções da página anterior não existem mais.
   * Derivado durante o render em vez de `setAtiva(null)` dentro do efeito, que
   * pintava a barra com o item errado por um quadro antes de corrigir.
   */
  const [anterior, setAnterior] = useState(chave);
  if (anterior !== chave) {
    setAnterior(chave);
    setAtiva(null);
  }

  useEffect(() => {
    const secoes = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => Boolean(el));
    if (secoes.length === 0) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (entrada.isIntersecting) setAtiva(entrada.target.id);
          else setAtiva((atual) => (atual === entrada.target.id ? null : atual));
        }
      },
      { rootMargin: "-45% 0px -54% 0px" },
    );
    secoes.forEach((secao) => observador.observe(secao));
    return () => observador.disconnect();
  }, [ids]);

  return ativa;
}
