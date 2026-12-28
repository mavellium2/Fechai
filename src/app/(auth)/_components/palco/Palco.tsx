"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { Situacao } from "../../../(marketing)/_components/blocos/useBlocos";
import { useCalmo } from "../../../(marketing)/_components/useCalmo";
import { useMidia } from "../../../(marketing)/_components/useMidia";
import { Abas } from "./Abas";
import { useAviso } from "./avisos";
import { CENAS, NO_CADASTRO, PASSOS, ultimoPasso } from "./roteiro";
import { useDigitando, useRoteiro } from "./useRoteiro";

/** Só é baixado em tela larga: no celular o painel não aparece. */
const Cenario = dynamic(() => import("./Cenario").then((modulo) => modulo.Cenario), { ssr: false });

/** As frases dividem o mesmo lugar: a mais alta reserva o espaço, e nada pula na troca. */
function Frases({ cena, cadastro }: { cena: number; cadastro: boolean }) {
  return (
    <div className="grid">
      {CENAS.map((texto, i) => {
        const { frase, apoio } = cadastro && i === 0 ? NO_CADASTRO : texto;
        const ativa = i === cena;
        return (
          <div
            key={texto.chave}
            aria-hidden={!ativa}
            className={cn(
              "col-start-1 row-start-1 transition-[opacity,visibility]",
              ativa ? "delay-150 duration-300" : "invisible opacity-0 duration-150",
            )}
          >
            {/* Em `em`, a frase quebra no mesmo ponto nos dois tamanhos. */}
            <p className="max-w-[12em] text-balance font-display text-4xl font-bold leading-[1.06] tracking-tight xl:[@media(min-height:45rem)]:text-5xl">{frase}</p>
            <p className="mt-3 max-w-lg text-pretty text-base leading-relaxed text-white/70">{apoio}</p>
          </div>
        );
      })}
    </div>
  );
}

/** O lado escuro das telas de acesso. A primeira frase vem pronta do servidor, e as cenas chegam depois. */
export function Palco() {
  const cadastro = usePathname() === "/cadastro";
  // O mesmo corte do `lg:` que mostra o painel.
  const larga = useMidia("(min-width: 64rem)");
  const calmo = useCalmo();
  const digitando = useDigitando();
  const parado = useAviso() !== "livre";
  const [situacao, setSituacao] = useState<Situacao>("espera");
  // Quem digita não divide a atenção com uma troca de cena.
  const roteiro = useRoteiro(situacao === "viva" && !calmo && !digitando && !parado);

  const semCena = situacao === "parada";
  // Sem 3D só vale a primeira, que é a hora escrita. Com menos movimento, cada cena já aparece no fim.
  const { cena } = semCena ? PASSOS[0] : roteiro.passo;
  const passo = semCena || calmo ? PASSOS[ultimoPasso(cena)] : roteiro.passo;

  return (
    <div className="hidden bg-ink text-white lg:block">
      <div className="sticky top-0 flex h-svh flex-col overflow-hidden px-[clamp(2rem,6svh,3.5rem)] pb-[clamp(1rem,3.5svh,2rem)] pt-[clamp(2rem,6svh,3.5rem)]">
        {larga && <Cenario passo={passo} volta={roteiro.volta} aoMudar={setSituacao} />}
        <div className="relative mt-auto pt-[clamp(1rem,3svh,2rem)]">
          <Frases cena={cena} cadastro={cadastro} />
          <div className="mt-[clamp(0.75rem,2.5svh,1.5rem)] h-12">
            {larga && !semCena && <Abas roteiro={{ ...roteiro, passo }} comPausa={!calmo} />}
          </div>
        </div>
      </div>
    </div>
  );
}
