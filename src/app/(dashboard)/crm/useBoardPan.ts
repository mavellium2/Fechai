"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Rolar o quadro arrastando o fundo com o mouse (como na agenda do Clinicorp).
 * Só começa fora de card, link e botão: arrastar um card continua sendo mover,
 * e clicar num controle continua sendo clicar.
 */
export function useBoardPan() {
  const pan = useRef<{ pointerId: number; x: number; left: number } | null>(null);
  const [panning, setPanning] = useState(false);

  function end(event: ReactPointerEvent<HTMLDivElement>) {
    if (pan.current?.pointerId !== event.pointerId) return;
    pan.current = null;
    setPanning(false);
    const el = event.currentTarget;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
  }

  return {
    panning,
    handlers: {
      onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        const target = event.target as HTMLElement | null;
        if (!target || target.closest("[data-crm-card], a, button, input, textarea, select, summary, [role='button']")) return;
        const el = event.currentTarget;
        if (el.scrollWidth <= el.clientWidth) return;
        pan.current = { pointerId: event.pointerId, x: event.clientX, left: el.scrollLeft };
        el.setPointerCapture(event.pointerId);
        setPanning(true);
      },
      onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
        const current = pan.current;
        if (!current || current.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.currentTarget.scrollLeft = current.left - (event.clientX - current.x);
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}
