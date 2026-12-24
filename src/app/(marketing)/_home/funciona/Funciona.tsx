"use client";

import { useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { motion, useScroll, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { PASSOS } from "../../_components/content";
import { useCalmo } from "../../_components/useCalmo";
import { Titulo } from "../Secao";
import { Filme } from "./Filme";
import { FILMES } from "./filmes";
import { useNaTela } from "./useNaTela";

const ULTIMO = FILMES.length - 1;

/** Quatro passos com o painel de verdade ao lado. Os clipes tocam em sequência e param no fim. */
export function Funciona() {
  const quadro = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLSpanElement>(null);
  const calmo = useCalmo();
  const naTela = useNaTela(quadro);
  const [passo, setPasso] = useState(0);
  /** `null` = a pessoa ainda não mexeu: toca sozinho, menos para quem pediu menos movimento. */
  const [escolha, setEscolha] = useState<boolean | null>(null);
  const querTocar = escolha ?? !calmo;

  const { scrollYProgress } = useScroll({ target: quadro, offset: ["start end", "center center"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [18, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.94, 1]);

  function vaPara(i: number) {
    setPasso(i);
    setEscolha(true);
  }
  function aoAcabar() {
    if (passo < ULTIMO) setPasso(passo + 1);
    else setEscolha(false);
  }

  return (
    <section
      id="como-funciona"
      data-tom="dia"
      aria-labelledby="como-funciona-titulo"
      className="bg-paper py-20 text-ink lg:py-32"
    >
      <div className="mx-auto grid max-w-6xl gap-8 px-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-center lg:gap-14">
        {/* No celular o vídeo entra entre o título e os passos, para o passo da vez ficar logo abaixo dele. */}
        <div className="contents lg:block">
          <Titulo id="como-funciona">Você conversa com ele antes dos seus clientes.</Titulo>
          <ol className="order-3 border-b border-ink/10 lg:mt-10 lg:border-b-0">
            {PASSOS.map((item, i) => {
              const ativo = i === passo;
              return (
                <li key={item.n} className="border-t border-ink/10">
                  <button
                    type="button"
                    onClick={() => vaPara(i)}
                    aria-current={ativo ? "step" : undefined}
                    className={cn(
                      "flex w-full items-baseline gap-4 rounded-control py-4 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-iris",
                      ativo ? "text-ink" : "text-neutral hover:text-ink",
                    )}
                  >
                    <span className="w-4 font-mono text-sm tabular-nums">{i + 1}</span>
                    <span className="font-display text-lg font-semibold leading-snug lg:text-xl">{item.title}</span>
                  </button>
                  <div
                    className={cn(
                      "grid transition-[grid-template-rows,opacity] duration-300 ease-out",
                      ativo ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                    )}
                  >
                    <div className="overflow-hidden">
                      <p className="min-h-[4.75rem] pl-8 text-base leading-relaxed text-neutral">{item.desc}</p>
                      <span className="mb-4 ml-8 mt-3 block h-0.5 overflow-hidden rounded-full bg-ink/10">
                        {ativo && (
                          <span
                            ref={barra}
                            className="block h-full origin-left bg-iris transition-transform duration-300 ease-linear"
                            style={{ transform: "scaleX(0)" }}
                          />
                        )}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="order-2 [perspective:1400px] lg:order-none">
          <motion.div
            ref={quadro}
            style={calmo ? undefined : { rotateX, scale }}
            className="relative aspect-[4/5] overflow-hidden rounded-surface border border-ink/10 bg-white shadow-[0_32px_64px_-32px_rgba(20,23,31,0.35)] sm:aspect-[16/10]"
          >
            {FILMES.map((nome, i) => (
              <Filme
                key={nome}
                nome={nome}
                ativo={i === passo}
                tocar={naTela && querTocar}
                aoAcabar={aoAcabar}
                aoAndar={(fracao) => {
                  if (barra.current) barra.current.style.transform = `scaleX(${fracao})`;
                }}
              />
            ))}
          </motion.div>
          <div className="mt-3 flex items-center justify-between gap-4">
            <p className="text-sm text-neutral">Gravado no painel do fechai, com uma clínica fictícia.</p>
            <button
              type="button"
              onClick={() => setEscolha(!querTocar)}
              aria-label={querTocar ? "Pausar o vídeo" : "Tocar o vídeo"}
              className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-iris"
            >
              {querTocar ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
