"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Abaixo disto entra a gravação do painel no celular, em pé. */
const ESTREITO = "(max-width: 639px)";

/**
 * Um clipe curto do painel. A imagem parada segura o lugar; o vídeo só é baixado
 * quando chega a vez dele, e só a versão do tamanho de tela da pessoa.
 */
export function Filme({
  nome,
  ativo,
  tocar,
  aoAndar,
  aoAcabar,
}: {
  nome: string;
  ativo: boolean;
  tocar: boolean;
  aoAndar: (fracao: number) => void;
  aoAcabar: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [rodou, setRodou] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (!ativo) {
      el.pause();
      if (el.currentTime) el.currentTime = 0;
      return;
    }
    if (!tocar) return el.pause();
    if (!el.src) el.src = `/landing/${nome}${window.matchMedia(ESTREITO).matches ? "-m" : ""}.mp4`;
    // O navegador pode recusar (economia de dados): a imagem parada continua no lugar.
    el.play().catch(() => {});
  }, [ativo, nome, tocar]);

  return (
    <div className={cn("absolute inset-0 transition-opacity duration-300", !ativo && "opacity-0")}>
      <picture>
        <source media={ESTREITO} srcSet={`/landing/${nome}-m.webp`} />
        <img
          src={`/landing/${nome}.webp`}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover object-top"
        />
      </picture>
      <video
        ref={video}
        muted
        playsInline
        preload="none"
        tabIndex={-1}
        aria-hidden
        onPlaying={() => setRodou(true)}
        onTimeUpdate={(e) => {
          const { currentTime, duration } = e.currentTarget;
          if (ativo && duration) aoAndar(currentTime / duration);
        }}
        onEnded={aoAcabar}
        className={cn(
          "absolute inset-0 size-full object-cover object-top transition-opacity duration-200",
          rodou ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}
