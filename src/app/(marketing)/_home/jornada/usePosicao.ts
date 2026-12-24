import { useEffect, useState, type RefObject } from "react";
import { useMotionValue } from "motion/react";
import { posicaoNaLista } from "./geometria";

/**
 * Em que ponto da lista de momentos a pessoa está lendo. Observa a rolagem nativa,
 * sem sequestrá-la.
 *
 * A linha de leitura é o meio da tela. No celular o palco fica preso em cima do texto
 * e reserva, na própria margem de baixo, o espaço da fala: a linha é o fim desse espaço.
 */
export function usePosicao(
  lista: RefObject<HTMLElement | null>,
  palco: RefObject<HTMLElement | null>,
  total: number,
) {
  const posicao = useMotionValue(0);
  const [ativo, setAtivo] = useState(0);
  const [viva, setViva] = useState(false);

  useEffect(() => {
    const el = lista.current;
    const cena = palco.current;
    if (!el || !cena) return;
    let raf = 0;

    const ler = () => {
      raf = 0;
      const caixa = el.getBoundingClientRect();
      const presa = cena.getBoundingClientRect();
      const fala = parseFloat(getComputedStyle(cena).marginBottom);
      const linha = fala ? presa.bottom + fala : window.innerHeight / 2;
      const x = posicaoNaLista(linha, caixa.top, caixa.height, total);
      posicao.set(x);
      setAtivo(Math.round(x));
      setViva(true);
    };
    const pede = () => {
      if (!raf) raf = requestAnimationFrame(ler);
    };

    pede();
    window.addEventListener("scroll", pede, { passive: true });
    window.addEventListener("resize", pede);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", pede);
      window.removeEventListener("resize", pede);
    };
  }, [lista, palco, posicao, total]);

  return { posicao, ativo, viva };
}

/** O mesmo valor, `ms` depois: acompanha uma transição que ainda está acontecendo. */
export function useAtrasado<T>(valor: T, ms: number) {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const id = setTimeout(() => setAtrasado(valor), ms);
    return () => clearTimeout(id);
  }, [valor, ms]);
  return atrasado;
}
