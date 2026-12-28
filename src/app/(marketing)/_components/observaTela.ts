/**
 * Avisa quando o elemento entra na tela ou sai dela, e devolve como parar de observar.
 *
 * Com o aparelho ocupado, o navegador junta vários avisos em uma entrega só, do mais antigo
 * ao mais novo. Vale o último: ler o primeiro deixaria a cena ou o vídeo parado para sempre.
 */
export function observaTela(
  el: Element,
  aoMudar: (aviso: IntersectionObserverEntry) => void,
  opcoes?: IntersectionObserverInit,
) {
  const observador = new IntersectionObserver((avisos) => aoMudar(avisos[avisos.length - 1]), opcoes);
  observador.observe(el);
  return () => observador.disconnect();
}
