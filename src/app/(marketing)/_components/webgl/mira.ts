export type Mira = {
  /** Quanto girar por causa do ponteiro, em radianos: horizontal e vertical. */
  alvo: [number, number];
  destroi: () => void;
};

/**
 * O objeto acompanha o ponteiro do mouse. No toque não faz nada: rolar a página não é
 * apontar. Também não se mexe para quem pediu menos movimento.
 */
export function criaMira(canvas: HTMLCanvasElement, forca: [number, number], aoMexer: () => void): Mira {
  const alvo: [number, number] = [0, 0];
  const calmo = window.matchMedia("(prefers-reduced-motion: reduce)");

  function aoMover(evento: PointerEvent) {
    if (evento.pointerType !== "mouse" || calmo.matches) return;
    const caixa = canvas.getBoundingClientRect();
    alvo[0] = ((evento.clientX - caixa.left - caixa.width / 2) / window.innerWidth) * forca[0];
    alvo[1] = ((evento.clientY - caixa.top - caixa.height / 2) / window.innerHeight) * forca[1];
    aoMexer();
  }

  window.addEventListener("pointermove", aoMover, { passive: true });
  return { alvo, destroi: () => window.removeEventListener("pointermove", aoMover) };
}
