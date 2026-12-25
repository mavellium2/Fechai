"use client";

import { useImperativeHandle, useRef, type PointerEvent, type Ref } from "react";
import { cn } from "@/lib/utils";
import type { MapFrame } from "./map-engine";
import { toWorld, type Point } from "./map-camera";
import { MAP_GROUPS } from "./map-groups";

const WIDTH = 168;
const HEIGHT = 104;
const PAD = 8;

export type MinimapHandle = { draw: (frame: MapFrame) => void };

function scaleOf({ layout: { bounds } }: MapFrame) {
  const scale = Math.min((WIDTH - PAD * 2) / bounds.width, (HEIGHT - PAD * 2) / bounds.height);
  return { scale, left: (WIDTH - bounds.width * scale) / 2 - bounds.x * scale, top: (HEIGHT - bounds.height * scale) / 2 - bounds.y * scale };
}

/** O mapa inteiro em miniatura, com a área que está na tela. Clicar ou arrastar leva até lá. */
export function MapMinimap({ ref, shown, onMove }: { ref: Ref<MinimapHandle>; shown: boolean; onMove: (point: Point) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<MapFrame | null>(null);

  useImperativeHandle(ref, () => ({
    draw(frame) {
      last.current = frame;
      const ctx = canvas.current?.getContext("2d");
      if (!ctx) return;
      const { scale, left, top } = scaleOf(frame);
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      for (const { placed, x, y, alpha } of frame.sprites.values()) {
        const radius = placed.kind === "core" ? 5 : placed.kind === "category" ? 2.5 : 1;
        ctx.globalAlpha = alpha * (placed.kind === "item" ? 0.7 : 1);
        ctx.fillStyle = placed.kind === "core" ? "#4b3cf0" : MAP_GROUPS[placed.group].stage;
        ctx.beginPath(); ctx.arc(x * scale + left, y * scale + top, radius, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      const from = toWorld(frame.camera, frame.size, { x: 0, y: 0 });
      const to = toWorld(frame.camera, frame.size, { x: frame.size.width, y: frame.size.height });
      const x = Math.max(1, from.x * scale + left);
      const y = Math.max(1, from.y * scale + top);
      ctx.strokeStyle = "#f7f8fb";
      ctx.lineWidth = 1.25;
      ctx.strokeRect(x, y, Math.min(WIDTH - 1, to.x * scale + left) - x, Math.min(HEIGHT - 1, to.y * scale + top) - y);
    },
  }), []);

  function go(event: PointerEvent<HTMLCanvasElement>) {
    if (!last.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const { scale, left, top } = scaleOf(last.current);
    onMove({ x: (event.clientX - rect.left - left) / scale, y: (event.clientY - rect.top - top) / scale });
  }

  return (
    <canvas
      ref={canvas} aria-hidden width={WIDTH * 2} height={HEIGHT * 2} style={{ width: WIDTH, height: HEIGHT }}
      className={cn("touch-none cursor-pointer rounded-control border panel:border-line-strong panel:bg-[#1a192e]/90", !shown && "hidden")}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); go(event); }}
      onPointerMove={(event) => { if (event.buttons === 1) go(event); }}
    />
  );
}
