import { useSyncExternalStore } from "react";

const formato = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const MINUTO = 60_000;

/** Avisa na virada do minuto e na volta à aba: em segundo plano, o navegador atrasa os temporizadores. */
function assina(avisa: () => void) {
  let id = 0;
  const marca = () => {
    id = window.setTimeout(vira, MINUTO - (Date.now() % MINUTO) + 20);
  };
  const vira = () => {
    avisa();
    marca();
  };
  marca();
  document.addEventListener("visibilitychange", avisa);
  return () => {
    window.clearTimeout(id);
    document.removeEventListener("visibilitychange", avisa);
  };
}

/** A hora do aparelho de quem está na tela, no formato "21:47". Só no navegador: o servidor não sabe. */
export const useHora = () => useSyncExternalStore(assina, () => formato.format(Date.now()));

function hoje() {
  const agora = new Date();
  return [agora.getFullYear(), agora.getMonth() + 1, agora.getDate()].join("-");
}

/** O dia no mesmo aparelho, no formato "2026-12-28". */
export const useDia = () => useSyncExternalStore(assina, hoje);
