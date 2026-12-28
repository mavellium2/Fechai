"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useCalmo } from "../../_components/useCalmo";
import { criaMostruario, type Carteira } from "../_blocos/mostruario";
import { useBlocos } from "../../_components/blocos/useBlocos";

/**
 * Os clientes do simulador em blocos. É decorativo: os números estão todos no texto ao
 * lado. Com menos movimento, os blocos trocam de lugar sem voar.
 */
export function Tabuleiro({ clientes, centavosPorCliente, inicial, className }: Carteira & { inicial: Carteira; className?: string }) {
  const calmo = useCalmo();
  const [mostruario] = useState(() => criaMostruario(inicial));
  const { canvas, situacao, acorda } = useBlocos("dia", mostruario);
  const mudou = clientes !== inicial.clientes || centavosPorCliente !== inicial.centavosPorCliente;

  useEffect(() => {
    mostruario.muda({ clientes, centavosPorCliente });
    if (calmo) mostruario.salta();
    acorda();
  }, [acorda, calmo, centavosPorCliente, clientes, mostruario]);

  return (
    <div aria-hidden className={cn("relative", className)}>
      {/* A imagem parada mostra a carteira inicial: se a conta mudou e não há 3D, ela sai de cena. */}
      <picture className={cn("transition-opacity duration-300", (situacao === "viva" || (situacao === "parada" && mudou)) && "opacity-0")}>
        <img
          src="/landing/carteira.webp"
          alt=""
          width={1200}
          height={800}
          loading="lazy"
          className="absolute inset-0 size-full object-contain"
        />
      </picture>
      <canvas
        ref={canvas}
        className={cn("absolute inset-0 size-full transition-opacity duration-300", situacao !== "viva" && "opacity-0")}
      />
    </div>
  );
}
