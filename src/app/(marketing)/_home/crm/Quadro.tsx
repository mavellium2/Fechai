"use client";

import { useRef, useState, type CSSProperties } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { Ficha } from "./Ficha";
import { COLUNAS, ESTREIA, PESSOAS, colunaEm, quadroEm } from "./pessoas";
import { SOLTAS, useAbertura } from "./useAbertura";
import "./crm.css";

const TOTAL = ESTREIA.historia.length + 1;
/** Acontecimentos até a estreia parar na última coluna. */
const CHEGADA = ESTREIA.historia.findLastIndex(({ coluna }) => coluna !== undefined) + 1;

/** O quadro de vendas com a ficha de quem está escolhido ao lado. */
export function Quadro() {
  const quadro = useRef<HTMLDivElement>(null);
  const [escolhida, setEscolhida] = useState(ESTREIA.id);
  const { passo, termina } = useAbertura(quadro, TOTAL);
  const cartas = quadroEm(passo);

  function abre(id: string) {
    termina();
    setEscolhida(id);
  }

  return (
    <div ref={quadro} data-solto={passo === SOLTAS} className="crm-quadro rounded-surface">
      <div className="crm-raias">
        <div aria-hidden className="crm-fundo">
          {COLUNAS.map((nome, i) => (
            <p key={nome} className="crm-raia">
              {nome}
              <span className="hidden font-normal tabular-nums text-neutral lg:inline">
                {cartas.filter(({ coluna }) => coluna === i).length}
              </span>
            </p>
          ))}
        </div>
        <ul aria-label="Pessoas no quadro de vendas" className="crm-lista">
          {cartas.map(({ pessoa, coluna, vaga }, i) => {
            const ativa = pessoa.id === escolhida;
            return (
              <motion.li
                key={pessoa.id}
                layout
                layoutDependency={`${coluna}:${vaga}`}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
                className="crm-carta"
                style={{ "--coluna": coluna, "--vaga": vaga, "--i": i } as CSSProperties}
                data-na-mao={pessoa === ESTREIA && passo > 0 && passo < CHEGADA}
              >
                <div className="crm-giro">
                  {passo <= 0 && (
                    <span aria-hidden className="crm-bolha">
                      {pessoa.mensagem}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-pressed={ativa}
                    onClick={() => abre(pessoa.id)}
                    className={cn(
                      "crm-frente rounded-control border bg-white text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-iris",
                      ativa ? "border-ink/60" : "border-ink/10 hover:border-ink/30",
                    )}
                  >
                    <span className="flex items-center gap-1.5 font-display text-sm font-semibold lg:gap-2 lg:text-base">
                      <span
                        aria-hidden
                        className={cn("size-2 shrink-0 rounded-full", ativa ? "bg-signal" : "hidden bg-ink/15 lg:block")}
                      />
                      {pessoa.nome}
                    </span>
                    <span className="mt-0.5 hidden text-sm text-neutral lg:block">
                      {pessoa.cartao[0]}
                      <span className="hidden xl:inline">, {pessoa.cartao[1]}</span>
                    </span>
                    <span className="sr-only">, {COLUNAS[colunaEm(pessoa)]}</span>
                  </button>
                </div>
              </motion.li>
            );
          })}
        </ul>
        <p className="crm-dica text-sm text-neutral">Escolha alguém para ver a história.</p>
      </div>

      <div className="crm-fichas">
        {PESSOAS.map((pessoa) => (
          <Ficha
            key={pessoa.id}
            pessoa={pessoa}
            aberta={pessoa.id === escolhida}
            passo={pessoa === ESTREIA ? passo : pessoa.historia.length + 1}
          />
        ))}
      </div>
    </div>
  );
}
