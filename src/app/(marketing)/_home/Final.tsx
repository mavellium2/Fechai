"use client";

import { useRef, useSyncExternalStore } from "react";
import { ButtonLink } from "@/components/ui/button";
import { FRASE_TESTE } from "../_components/content";
import { useNaTela } from "../_components/filmes/useNaTela";
import { Sinal3D } from "./sinal/Sinal3D";

const HORA_DA_PAGINA = 21 * 60 + 47;

const assina = (avisa: () => void) => {
  const id = setInterval(avisa, 30_000);
  return () => clearInterval(id);
};
/** Depois das 21h47 no relógio de quem lê, a próxima mensagem é a de amanhã. */
const quando = () => {
  const agora = new Date();
  return agora.getHours() * 60 + agora.getMinutes() >= HORA_DA_PAGINA ? "Amanhã" : "Hoje";
};
const noServidor = () => "Hoje";

export function Final() {
  const palco = useRef<HTMLDivElement>(null);
  const chegou = useNaTela(palco, 0.6);
  const dia = useSyncExternalStore(assina, quando, noServidor);

  return (
    <section data-tom="noite" aria-labelledby="final-titulo" className="overflow-hidden bg-ink px-4 py-20 text-center text-white lg:py-28">
      <div ref={palco} className="mx-auto h-56 max-w-md lg:h-80">
        <Sinal3D estado={chegou ? "pronto" : "digitando"} foraDaTela className="h-full" />
      </div>
      <h2 id="final-titulo" className="mx-auto mt-4 max-w-3xl text-balance font-display text-4xl font-bold leading-[1.06] tracking-tight lg:text-6xl">
        {dia}, às 21h47, alguém vai te chamar.
      </h2>
      <p className="mx-auto mt-6 max-w-lg text-pretty text-base leading-relaxed text-white/70 lg:text-xl lg:leading-relaxed">
        Deixe a resposta pronta. São {FRASE_TESTE}, sem cartão.
      </p>
      <ButtonLink href="/cadastro" variant="cta" size="lg" className="mt-8 text-ink focus-visible:ring-offset-ink">
        Criar minha conta grátis
      </ButtonLink>
    </section>
  );
}
