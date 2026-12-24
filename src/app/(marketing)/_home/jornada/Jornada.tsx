"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { AMANHECE, MOMENTOS } from "./momentos";
import { CHAVES, SEGMENTOS, type ChaveSegmento } from "./segmentos";
import { Tambor } from "./Tambor";
import { Trilho } from "./Trilho";
import { useAtrasado, usePosicao } from "./usePosicao";
import "./jornada.css";

function Seletor({ valor, aoTrocar }: { valor: ChaveSegmento; aoTrocar: (chave: ChaveSegmento) => void }) {
  return (
    <div role="group" aria-label="Exemplo de negócio" className="flex flex-wrap items-center gap-2">
      {CHAVES.map((chave) => (
        <button
          key={chave}
          type="button"
          aria-pressed={chave === valor}
          onClick={() => aoTrocar(chave)}
          className={cn(
            "rounded-control border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-iris",
            chave === valor
              ? "border-white bg-white text-ink"
              : "border-white/20 text-white/75 hover:border-white/50 hover:text-white",
          )}
        >
          {SEGMENTOS[chave].nome}
        </button>
      ))}
    </div>
  );
}

/**
 * Um contato, do primeiro "oi" ao relatório do mês. O texto conta a história inteira
 * sozinho; o tambor ao lado é ilustração e fica fora da leitura de tela.
 */
export function Jornada() {
  const lista = useRef<HTMLOListElement>(null);
  const palco = useRef<HTMLDivElement>(null);
  const [chave, setChave] = useState<ChaveSegmento>("clinica");
  const { posicao, ativo, viva } = usePosicao(lista, palco, MOMENTOS.length);
  const ceu = ativo >= AMANHECE ? "dia" : "noite";
  // O menu lê `data-tom`: ele só troca de cor quando o amanhecer chega lá em cima.
  const tom = useAtrasado(ceu, 550);

  return (
    <section
      id="acoes"
      aria-labelledby="acoes-titulo"
      data-ceu={ceu}
      data-tom={tom}
      data-viva={viva}
      className="jornada"
    >
      <div aria-hidden className="jornada-ceu">
        <div className="jornada-horizonte">
          <div className="jornada-aurora" />
          <div className="jornada-papel" />
        </div>
      </div>

      <div className="relative mx-auto max-w-6xl px-4 pb-10 pt-20 lg:grid lg:grid-cols-2 lg:gap-x-16 lg:pb-0 lg:pt-0">
        <div className="lg:pt-[22vh]">
          <h2 id="acoes-titulo" className="text-balance font-display text-3xl font-bold leading-tight tracking-tight text-white lg:text-5xl">
            Do oi ao fechado, na mesma conversa.
          </h2>
          <p className="mb-6 mt-4 text-base leading-relaxed text-white/70 lg:text-xl">
            Acompanhe um contato de exemplo do começo ao fim. Escolha o tipo de negócio:
          </p>
          <Seletor valor={chave} aoTrocar={setChave} />
        </div>

        <div
          ref={palco}
          aria-hidden
          className="jornada-palco mt-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0"
        >
          <Tambor posicao={posicao} ativo={ativo} segmento={SEGMENTOS[chave]} />
          <Trilho etapa={MOMENTOS[ativo].etapa} />
        </div>

        <div className="jornada-leitura lg:pb-[20vh] lg:pt-[6vh]">
          <ol ref={lista}>
            {MOMENTOS.map((momento, i) => (
              <li key={momento.titulo} data-ativo={i === ativo} className="jornada-momento">
                <div className="jornada-fala">
                  <p className="flex flex-row-reverse items-baseline justify-end gap-3 lg:flex-col lg:gap-0">
                    <span className="text-sm text-(--j-txt2) lg:text-base">{momento.dia}</span>{" "}
                    <span className="font-display text-5xl font-bold tabular-nums leading-none tracking-tight lg:text-7xl">
                      {momento.hora}
                    </span>
                  </p>
                  <h3 className="mt-3 text-balance font-display text-xl font-semibold leading-snug lg:mt-6 lg:text-2xl">
                    {momento.titulo}
                  </h3>
                  <p className="mt-2 max-w-md text-pretty text-base leading-relaxed text-(--j-txt2)">{momento.texto}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
