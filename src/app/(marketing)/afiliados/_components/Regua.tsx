"use client";

import { useRef, type PointerEvent } from "react";
import { cn } from "@/lib/utils";
import { MAXIMO_DE_CLIENTES } from "../_blocos/carteira";
import { NIVEIS } from "../conteudo";
import { clientesEm, posicaoDe } from "../regua";

const faixaDe = ({ de, ate }: (typeof NIVEIS)[number]) => (ate ? `${de} a ${ate} clientes` : `${de} clientes ou mais`);

/**
 * Quantos clientes, com os quatro níveis embaixo. Quem recebe teclado e leitor de tela é
 * um `range` nativo, de um em um; o ponteiro usa a escala em que cada nível tem a mesma largura.
 */
export function Regua({ clientes, texto, aoMudar }: { clientes: number; texto: string; aoMudar: (clientes: number) => void }) {
  const trilho = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const posicao = `${posicaoDe(clientes) * 100}%`;

  function arrasta(evento: PointerEvent) {
    if (!trilho.current || (evento.type === "pointermove" && !evento.buttons)) return;
    const { left, width } = trilho.current.getBoundingClientRect();
    aoMudar(clientesEm((evento.clientX - left) / width));
  }

  return (
    <div>
      <div
        className="relative h-11 cursor-pointer touch-pan-y select-none"
        onPointerDown={(evento) => {
          evento.currentTarget.setPointerCapture(evento.pointerId);
          arrasta(evento);
          // O foco fica no campo, para as setas continuarem de onde o dedo parou.
          evento.preventDefault();
          campo.current?.focus({ preventScroll: true });
        }}
        onPointerMove={arrasta}
      >
        <input
          ref={campo}
          type="range"
          min={1}
          max={MAXIMO_DE_CLIENTES}
          value={clientes}
          onChange={(evento) => aoMudar(Number(evento.target.value))}
          aria-label="Clientes ativos"
          aria-valuetext={texto}
          className="peer sr-only"
        />
        <div ref={trilho} className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-ink/10">
          <div className="h-full rounded-full bg-iris" style={{ width: posicao }} />
        </div>
        <div
          aria-hidden
          style={{ left: posicao }}
          className="absolute top-1/2 size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-iris bg-white shadow-[0_2px_8px_rgba(20,23,31,0.25)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-iris"
        />
      </div>
      <ol className="mt-2 grid grid-cols-4">
        {NIVEIS.map((nivel) => {
          const dentro = clientes >= nivel.de && (!nivel.ate || clientes <= nivel.ate);
          return (
            <li
              key={nivel.nome}
              aria-current={dentro ? "true" : undefined}
              className={cn("border-l border-ink/15 pl-2 transition-colors duration-300 sm:pl-3", dentro ? "text-ink" : "text-neutral")}
            >
              <p className="font-display text-xl font-bold tabular-nums leading-none sm:text-2xl">{nivel.comissao}</p>
              <p className="mt-1.5 text-sm font-medium">{nivel.nome}</p>
              <p className="hidden text-sm sm:block">{faixaDe(nivel)}</p>
              <p className="text-sm sm:hidden">{nivel.ate ? `${nivel.de} a ${nivel.ate}` : `${nivel.de} ou +`}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
