"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { criaMotor, type EstadoSinal, type Motor } from "./motor";

/**
 * A assinatura da marca em 3D: três bolas "digitando" que se fundem em um check.
 *
 * A imagem parada vem do servidor e continua valendo sem JS, sem WebGL2 ou com
 * menos movimento. O canvas só aparece por cima depois do primeiro quadro.
 */
export function Sinal3D({
  estado,
  foraDaTela,
  className,
}: {
  estado: EstadoSinal;
  /** Longe do topo da página: a imagem espera a rolagem para ser baixada. */
  foraDaTela?: boolean;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const motor = useRef<Motor | null>(null);
  const [viva, setViva] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    motor.current = criaMotor(el, () => setViva(true));
    const aoPerder = () => setViva(false);
    el.addEventListener("webglcontextlost", aoPerder);
    return () => {
      el.removeEventListener("webglcontextlost", aoPerder);
      motor.current?.destroi();
      motor.current = null;
    };
  }, []);

  useEffect(() => {
    motor.current?.vai(estado);
  }, [estado]);

  return (
    <div aria-hidden className={cn("relative", className)}>
      <picture className={cn("block transition-opacity duration-300", viva && "opacity-0")}>
        <source media="(prefers-reduced-motion: reduce)" srcSet="/landing/sinal-check.webp" />
        <img
          src={estado === "pronto" && !viva ? "/landing/sinal-check.webp" : "/landing/sinal-pontos.webp"}
          alt=""
          width={960}
          height={960}
          loading={foraDaTela ? "lazy" : undefined}
          className="absolute inset-0 size-full object-contain"
        />
      </picture>
      <canvas
        ref={canvas}
        className={cn("absolute inset-0 size-full transition-opacity duration-300", viva ? "opacity-100" : "opacity-0")}
      />
    </div>
  );
}
