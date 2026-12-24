"use client";

import { useEffect, useState } from "react";
import { Pause, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import { useCalmo } from "../../_components/useCalmo";
import { Sinal3D } from "../sinal/Sinal3D";
import { PASSO_PARADO, ROTEIRO, conversaDo } from "./roteiro";

const ULTIMO = ROTEIRO.length - 1;

function Bolha({ minha, children }: { minha?: boolean; children: string }) {
  return (
    <motion.p
      initial={{ opacity: 0, y: 14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.28, ease: "easeOut", delay: minha ? 0.6 : 0 }}
      className={cn(
        "absolute max-w-[78%] rounded-surface px-4 py-3 text-sm leading-snug sm:text-base sm:leading-snug lg:max-w-xs",
        minha
          ? "bottom-[6%] right-0 origin-bottom-right rounded-br-sm bg-iris text-white lg:bottom-[14%]"
          : "left-0 top-[4%] origin-top-left rounded-tl-sm bg-white text-ink lg:top-[10%]",
      )}
    >
      {children}
      <span className={cn("float-right ml-2 mt-1.5 font-mono text-micro", minha ? "text-white/85" : "text-neutral")}>
        21:47
      </span>
    </motion.p>
  );
}

/** A conversa chega, as três bolas "digitam" e viram um check quando a resposta sai. */
export function HeroPalco() {
  const calmo = useCalmo();
  const [passo, setPasso] = useState(0);
  const [tocando, setTocando] = useState(true);
  const visto = calmo ? PASSO_PARADO : passo;
  const { chave, estado, ms } = ROTEIRO[visto];
  const conversa = conversaDo(visto);
  const andando = tocando && !calmo && passo < ULTIMO;

  useEffect(() => {
    if (!andando) return;
    const id = setTimeout(() => setPasso((atual) => Math.min(ULTIMO, atual + 1)), ms);
    return () => clearTimeout(id);
  }, [andando, ms, passo]);

  function alterna() {
    if (andando) return setTocando(false);
    if (passo === ULTIMO) setPasso(0);
    setTocando(true);
  }

  return (
    <div className="relative mx-auto h-[clamp(13rem,34svh,20rem)] w-full max-w-md lg:order-2 lg:h-auto lg:max-w-none">
      <div
        role="img"
        aria-label={`Exemplo de conversa. Às 21:47 alguém pergunta: “${conversa.pergunta}” O agente responde na hora: “${conversa.resposta}”`}
        className="relative h-full lg:aspect-square"
      >
        <Sinal3D estado={estado} className="absolute inset-x-0 -inset-y-[8%] lg:-inset-x-[8%]" />
        <div aria-hidden>
          <AnimatePresence mode="popLayout" initial={false}>
            <Bolha key={`${chave}-pergunta`}>{conversa.pergunta}</Bolha>
            {estado === "pronto" && (
              <Bolha key={`${chave}-resposta`} minha>
                {conversa.resposta}
              </Bolha>
            )}
          </AnimatePresence>
        </div>
      </div>
      {!calmo && (
        <button
          type="button"
          onClick={alterna}
          aria-label={andando ? "Pausar a demonstração" : "Ver a demonstração de novo"}
          className="absolute bottom-0 left-0 flex size-10 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-iris"
        >
          {andando ? <Pause size={16} aria-hidden /> : <RotateCcw size={16} aria-hidden />}
        </button>
      )}
    </div>
  );
}
