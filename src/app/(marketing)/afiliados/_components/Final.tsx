"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CADASTRO_AFILIADO } from "@/modules/affiliates/config";
import { useCalmo } from "../../_components/useCalmo";
import { useNaTela } from "../../_components/filmes/useNaTela";
import { PARTIDA_S, primeiroBlocoEm } from "../_blocos/escada";
import { useBlocos } from "../../_components/blocos/useBlocos";

/** O bloco espera no alto até `solta()`. */
function criaQueda() {
  let segundos = 0;
  let solto = false;
  return {
    solta() {
      solto = true;
    },
    anda(dt: number) {
      if (solto) segundos = Math.min(PARTIDA_S, segundos + dt);
      return { ...primeiroBlocoEm(segundos), segue: solto && segundos < PARTIDA_S };
    },
  };
}

/** A página acaba onde a escada começa: no primeiro bloco. */
export function Final() {
  const palco = useRef<HTMLDivElement>(null);
  const chegou = useNaTela(palco, 0.6);
  const calmo = useCalmo();
  const [queda] = useState(criaQueda);
  const { canvas, situacao, acorda } = useBlocos("noite", calmo ? null : queda);
  const viva = situacao === "viva";

  useEffect(() => {
    if (!chegou) return;
    queda.solta();
    acorda();
  }, [acorda, chegou, queda]);

  return (
    <section data-tom="noite" aria-labelledby="final-titulo" className="overflow-hidden bg-ink px-4 pb-20 pt-10 text-center text-white lg:pb-28 lg:pt-16">
      <div ref={palco} aria-hidden className="pointer-events-none relative mx-auto aspect-[8/5] max-w-xl">
        <picture className={cn("transition-opacity duration-300", viva && "opacity-0")}>
          <img src="/landing/bloco.webp" alt="" width={960} height={600} loading="lazy" className="absolute inset-0 size-full object-contain" />
        </picture>
        <canvas ref={canvas} className={cn("absolute inset-0 size-full transition-opacity duration-300", !viva && "opacity-0")} />
      </div>
      <h2 id="final-titulo" className="mx-auto max-w-3xl text-balance font-display text-4xl font-bold leading-[1.06] tracking-tight lg:text-6xl">
        Tudo começa com um.
      </h2>
      <p className="mx-auto mt-6 max-w-lg text-pretty text-base leading-relaxed text-white/70 lg:text-xl lg:leading-relaxed">
        Entrar é grátis, não há meta mínima, e o seu link nasce junto com a conta.
      </p>
      <ButtonLink href={CADASTRO_AFILIADO} variant="cta" size="lg" className="mt-8 text-ink focus-visible:ring-offset-ink">
        Quero ser afiliado
      </ButtonLink>
      <p className="mt-6 text-base text-white/70">
        Já tem conta?{" "}
        <Link
          href="/afiliado"
          className="rounded-control font-medium text-white underline decoration-white/30 underline-offset-4 transition-colors hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-iris"
        >
          Ative o programa no painel
        </Link>
      </p>
    </section>
  );
}
