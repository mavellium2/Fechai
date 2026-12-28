import { useEffect, useSyncExternalStore } from "react";

/** Em que pé está o envio do formulário ao lado do painel. */
export type Aviso = "livre" | "espera" | "erro" | "pronto";

let atual: Aviso = "livre";
const ouvintes = new Set<() => void>();

function conta(aviso: Aviso) {
  atual = aviso;
  ouvintes.forEach((ouve) => ouve());
}

function assina(ouve: () => void) {
  ouvintes.add(ouve);
  return () => {
    ouvintes.delete(ouve);
  };
}

export const useAviso = () => useSyncExternalStore(assina, () => atual, (): Aviso => "livre");

/** O formulário conta ao painel só em que fase está. Nada do que a pessoa digitou sai dele. */
export function useAvisaPalco(fase: "idle" | "loading" | "done", ...erros: (string | null)[]) {
  const parado: Aviso = erros.some(Boolean) ? "erro" : "livre";
  const aviso = fase === "loading" ? "espera" : fase === "done" ? "pronto" : parado;
  useEffect(() => conta(aviso), [aviso]);
  useEffect(() => () => conta("livre"), []);
}
