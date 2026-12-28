"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { cn } from "@/lib/utils";
import { useBlocos, type Situacao } from "../../../(marketing)/_components/blocos/useBlocos";
import { useCalmo } from "../../../(marketing)/_components/useCalmo";
import { CHAVES, SEGMENTOS } from "../../../(marketing)/_home/jornada/segmentos";
import { useAviso } from "./avisos";
import { desenhoDe, falasDe } from "./cenas";
import { doCheck } from "./desenhos/check";
import { criaElenco } from "./elenco";
import { Falas } from "./Falas";
import { IMPRESSOS } from "./impressos";
import type { Passo } from "./roteiro";
import { useDia, useHora } from "./useHora";

const FAIXA = "h-[clamp(4.75rem,11svh,6rem)]";

/**
 * As cenas do painel. São sempre os mesmos blocos, que mudam de lugar, tamanho e cor de uma para
 * a outra. Eles pulam conforme a pessoa digita ao lado, e viram um check quando ela entra.
 */
export function Cenario({ passo, volta, aoMudar }: { passo: Passo; volta: number; aoMudar: (situacao: Situacao) => void }) {
  const calmo = useCalmo();
  const hora = useHora();
  const dia = useDia();
  const aviso = useAviso();
  const entrou = aviso === "pronto";
  const faixa = useRef<HTMLDivElement>(null);
  const vao = useRef<HTMLDivElement>(null);
  // Cada volta conta a história de um negócio, e cada visita começa por um deles.
  const [primeiro] = useState(() => Number(hora.slice(-2)));
  const conversa = SEGMENTOS[CHAVES[(primeiro + volta) % CHAVES.length]];
  const [elenco] = useState(criaElenco);
  const { canvas, situacao, acorda } = useBlocos("noite", elenco, IMPRESSOS);
  const desenho = useMemo(
    () => (entrou ? doCheck() : desenhoDe(passo, { hora, dia, conversa })),
    [conversa, dia, entrou, hora, passo],
  );
  const falas = falasDe(passo, conversa);

  useEffect(() => aoMudar(situacao), [aoMudar, situacao]);

  useEffect(() => {
    elenco.avisa(aviso);
    acorda();
  }, [acorda, aviso, elenco]);

  useEffect(() => {
    elenco.forma(desenho);
    if (calmo) elenco.salta();
    acorda();
  }, [acorda, calmo, desenho, elenco]);

  useEffect(() => {
    if (calmo) return;
    // Basta saber que houve uma tecla. O que foi digitado não é lido aqui.
    const aoDigitar = () => {
      elenco.tecla();
      acorda();
    };
    document.addEventListener("input", aoDigitar);
    return () => document.removeEventListener("input", aoDigitar);
  }, [acorda, calmo, elenco]);

  // O texto e os balões ocupam o lugar deles, e os blocos cabem no vão que sobra.
  useEffect(() => {
    const [tela, alto, lugar] = [canvas.current, faixa.current, vao.current];
    if (!tela || !alto || !lugar) return;
    const tamanho = new ResizeObserver(() => {
      const [fora, cima, dentro] = [tela, alto, lugar].map((el) => el.getBoundingClientRect());
      const [x, y] = [(px: number) => (px - fora.left) / fora.width, (px: number) => (px - fora.top) / fora.height];
      elenco.cabe({ x0: x(dentro.left), y0: y(dentro.top), x1: x(dentro.right), y1: y(dentro.bottom) }, y(cima.top));
      acorda();
    });
    tamanho.observe(tela);
    tamanho.observe(lugar);
    return () => tamanho.disconnect();
  }, [acorda, canvas, elenco]);

  const cena = entrou ? "check" : passo.chave;
  return (
    <div aria-hidden className="pointer-events-none flex min-h-0 flex-1 flex-col">
      <canvas
        ref={canvas}
        className={cn("absolute inset-0 size-full transition-opacity duration-300", situacao !== "viva" && "opacity-0")}
      />
      <MotionConfig reducedMotion="user">
        <div className="relative my-auto flex max-h-[38rem] min-h-0 flex-1 flex-col">
          <div ref={faixa} className={FAIXA}>
            <Falas cena={cena} falas={entrou ? [] : falas.alto} hora={hora} />
          </div>
          <div ref={vao} className="flex min-h-0 flex-1 items-center">
            {situacao === "parada" && <p className="font-display text-8xl font-bold leading-none tabular-nums">{hora}</p>}
          </div>
          <div className={cn("flex flex-col justify-end", FAIXA)}>
            <Falas cena={cena} falas={entrou ? [] : falas.baixo} hora={hora} />
          </div>
        </div>
      </MotionConfig>
    </div>
  );
}
