"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { Point } from "./map-camera";
import type { MapEngine } from "./map-engine";

const MOUSE_REACH = 14;
const TOUCH_REACH = 24;
/** Menos que isto ainda é um clique com a mão tremendo. */
const DRAG_FROM = 5;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };

type Options = {
  box: RefObject<HTMLDivElement | null>;
  engine: RefObject<MapEngine | null>;
  /** Em tela cheia a rolagem aproxima direto. Na página ela precisa do Ctrl para não prender quem está descendo. */
  full: boolean;
  onHover: (id: string | null) => void;
  onPick: (id: string, touch: boolean) => void;
};

/** Arrastar, pinçar, rolar e teclado. O que o gesto muda vai direto para o desenho, sem passar pelo React. */
export function useMapGestures({ box, engine, full, onHover, onPick }: Options) {
  const pointers = useRef(new Map<number, Point>());
  const travelled = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [wheelHint, setWheelHint] = useState(false);

  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = box.current?.getBoundingClientRect();
    return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) };
  };

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let timer = 0;
    // O React registra a rolagem como passiva, e aí não dá para impedir a página de descer.
    const onWheel = (event: WheelEvent) => {
      if (!full && !event.ctrlKey && !event.metaKey) {
        setWheelHint(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setWheelHint(false), 1_200);
        return;
      }
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      engine.current?.zoom(Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.004), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => { element.removeEventListener("wheel", onWheel); window.clearTimeout(timer); };
  }, [box, engine, full]);

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    if (pointers.current.size === 0) travelled.current = 0;
    pointers.current.set(event.pointerId, local(event));
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const at = local(event);
    const before = pointers.current.get(event.pointerId);
    if (!before) {
      if (event.pointerType === "mouse" && !(event.target as Element).closest("button")) onHover(engine.current?.hit(at, MOUSE_REACH)?.id ?? null);
      return;
    }
    travelled.current += Math.hypot(at.x - before.x, at.y - before.y);
    if (travelled.current < DRAG_FROM) return;
    if (!dragging) {
      // Capturar só agora: capturar no toque roubaria o clique dos botões.
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
      onHover(null);
    }
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, at);
    if (!other) { engine.current?.pan(at.x - before.x, at.y - before.y); return; }
    const was = Math.hypot(before.x - other.x, before.y - other.y);
    const now = Math.hypot(at.x - other.x, at.y - other.y);
    engine.current?.pan((at.x - before.x) / 2, (at.y - before.y) / 2);
    if (was > 0) engine.current?.zoom(now / was, { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 });
  }

  function onPointerUp(event: PointerEvent) {
    const pressed = pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) setDragging(false);
    if (!pressed || event.type === "pointercancel" || travelled.current >= DRAG_FROM || (event.target as Element).closest("button")) return;
    const touch = event.pointerType !== "mouse";
    const hit = engine.current?.hit(local(event), touch ? TOUCH_REACH : MOUSE_REACH);
    if (hit) onPick(hit.id, touch);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    const arrow = ARROWS[event.key];
    if (arrow) engine.current?.pan(...arrow);
    else if (event.key === "+" || event.key === "=") engine.current?.zoom(1.3, undefined, true);
    else if (event.key === "-") engine.current?.zoom(1 / 1.3, undefined, true);
    else if (event.key === "0") engine.current?.fit();
    else return;
    event.preventDefault();
  }

  return {
    dragging, wheelHint,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onPointerLeave: () => onHover(null), onKeyDown },
  };
}
