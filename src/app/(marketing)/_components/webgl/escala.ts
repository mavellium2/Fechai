/** Acima disto o aparelho não acompanha 60 quadros: a resolução cede antes da fluidez. */
const QUADRO_LENTO_MS = 24;
const AMOSTRA = 24;
const ESCALA_MINIMA = 0.75;

/** Quantos pixels desenhar por pixel de CSS, cedendo quando o aparelho não acompanha. */
export function criaEscala() {
  let escala = Math.min(window.devicePixelRatio || 1, 2);
  let soma = 0;
  let quadros = 0;
  return {
    valor: () => escala,
    /** Devolve `true` quando a escala acabou de cair. */
    mede(ms: number) {
      soma += ms;
      if (++quadros < AMOSTRA) return false;
      const lento = soma / quadros > QUADRO_LENTO_MS && escala > ESCALA_MINIMA;
      soma = 0;
      quadros = 0;
      if (lento) escala = Math.max(ESCALA_MINIMA, escala * 0.75);
      return lento;
    },
  };
}
