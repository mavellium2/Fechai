"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { formatBRL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { bpsToPercentLabel } from "@/modules/affiliates/config";
import { useCalmo } from "../../_components/useCalmo";
import { DEITADA, DURACAO_S, EM_PE, lugarDoValor, lugarParado, mesDaSimulacao, MESES, PARTIDA_S } from "../_blocos/escada";
import { useBlocos, type Direcao } from "../../_components/blocos/useBlocos";
import { PLANO_EXEMPLO } from "../conteudo";
import { COMECO, criaAndamento, FIM, type Placar } from "./andamento";

const nosMeses = (mes: number) => mesDaSimulacao(mes, PLANO_EXEMPLO.priceCents);
const comissaoNo = (mes: number) => bpsToPercentLabel(nosMeses(mes).bps);
/** O primeiro mês com comissão maior: é quando os blocos crescem. */
const VIRADA = Array.from({ length: MESES }, (_, i) => i + 1).find((mes) => nosMeses(mes).bps > nosMeses(1).bps) ?? MESES;
const DESCRICAO = `Escada de blocos com ${MESES} colunas, uma por mês. Cada mês repete os clientes do anterior e ganha mais um: são ${formatBRL(nosMeses(1).centavos)} no mês 1 e ${formatBRL(nosMeses(MESES).centavos)} no mês ${MESES}.`;

/** Posição do valor nos dois formatos de palco. O CSS escolhe qual vale. */
function posicao([x, y]: [number, number], [xl, yl]: [number, number]) {
  return { "--x": x, "--y": y, "--xl": xl, "--yl": yl } as CSSProperties;
}
const NO_COMECO = posicao(lugarParado(PARTIDA_S, EM_PE), lugarParado(PARTIDA_S, DEITADA));
const NO_FIM = posicao(lugarParado(DURACAO_S, EM_PE), lugarParado(DURACAO_S, DEITADA));

function Imagem({ pronta, some }: { pronta: boolean; some: boolean }) {
  const nome = `/landing/escada-${pronta ? "pronta" : "inicio"}`;
  return (
    <picture className={cn("transition-opacity duration-300", some && "opacity-0")}>
      <source media="(prefers-reduced-motion: reduce) and (min-width: 1024px)" srcSet="/landing/escada-pronta.webp" />
      <source media="(prefers-reduced-motion: reduce)" srcSet="/landing/escada-pronta-m.webp" />
      <source media="(min-width: 1024px)" srcSet={`${nome}.webp`} />
      <img src={`${nome}-m.webp`} alt="" width={800} height={800} className="absolute inset-0 size-full object-contain" />
    </picture>
  );
}

/**
 * Doze meses em blocos. Cada bloco é um cliente pagando, cada mês repete o anterior, e a
 * fileira coral é a primeira indicação, que atravessa todos eles.
 */
export function EscadaPalco() {
  const calmo = useCalmo();
  const valor = useRef<HTMLDivElement>(null);
  const [placar, setPlacar] = useState<Placar>(COMECO);
  const [andamento] = useState(() => criaAndamento(setPlacar));
  const direcao = useMemo<Direcao>(
    () => ({
      anda: andamento.anda,
      aoFilmar(camera, { meses }) {
        const lugar = lugarDoValor(camera, meses);
        for (const [nome, numero] of Object.entries(posicao(lugar, lugar))) {
          valor.current?.style.setProperty(nome, String(numero));
        }
      },
    }),
    [andamento],
  );
  const { canvas, situacao, acorda } = useBlocos("noite", calmo ? null : direcao);

  const parada = calmo || situacao === "parada";
  const { mes, andando } = parada ? FIM : placar;
  const { clientes, centavos } = nosMeses(mes);
  const Icone = andando ? Pause : mes === MESES ? RotateCcw : Play;

  return (
    <>
      <div
        role="img"
        aria-label={DESCRICAO}
        className="pointer-events-none relative mx-auto mt-4 aspect-square w-full max-w-md lg:absolute lg:bottom-0 lg:left-1/2 lg:mt-0 lg:aspect-[1.63] lg:w-[min(100vw,84.75rem,calc((100svh-4rem)*1.63))] lg:max-w-none lg:-translate-x-1/2"
      >
        <Imagem pronta={parada} some={situacao === "viva"} />
        <canvas
          ref={canvas}
          className={cn("absolute inset-0 size-full transition-opacity duration-300", situacao !== "viva" && "opacity-0")}
        />
        <div
          ref={valor}
          aria-hidden
          style={parada ? NO_FIM : NO_COMECO}
          className="absolute left-[clamp(6rem,calc(var(--x)*100%),calc(100%-6rem))] top-[calc(var(--y)*100%)] w-48 -translate-x-1/2 -translate-y-full pb-4 text-center lg:left-[clamp(6rem,calc(var(--xl)*100%),calc(100%-6rem))] lg:top-[calc(var(--yl)*100%)]"
        >
          <p className="font-display text-2xl font-bold tabular-nums tracking-tight lg:text-3xl">{formatBRL(centavos)}</p>
          <p className="mt-0.5 text-sm tabular-nums text-white/70">
            no mês {mes}, com {clientes} {clientes === 1 ? "cliente" : "clientes"}
          </p>
        </div>
      </div>

      <div className="relative z-10 flex items-start gap-2 lg:mt-auto lg:max-w-sm">
        {!parada && (
          <button
            type="button"
            onClick={() => {
              andamento.alterna();
              acorda();
            }}
            aria-label={andando ? "Pausar a simulação" : mes === MESES ? "Ver a simulação de novo" : "Continuar a simulação"}
            className="-ml-2.5 flex size-10 shrink-0 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-iris"
          >
            <Icone size={16} aria-hidden />
          </button>
        )}
        <p className="pt-2 text-pretty text-sm leading-relaxed text-white/60">
          Simulação com um cliente novo por mês no plano {PLANO_EXEMPLO.name}, sem cancelamentos. A fileira laranja é a
          primeira indicação, e no {VIRADA}º mês a comissão passa de {comissaoNo(VIRADA - 1)} para {comissaoNo(VIRADA)}.
        </p>
      </div>
    </>
  );
}
