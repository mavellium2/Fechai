import { useEffect, useState } from "react";
import { PASSOS, primeiroPasso, ultimoPasso } from "./roteiro";

/** "segue" passa de cena em cena. "fica" é de quem escolheu uma: ela toca até o fim e não sai dali. */
type Modo = "segue" | "fica" | "pausa";

/** Em que ponto da demonstração o painel está. `livre` diz se ela pode andar agora. */
export function useRoteiro(livre: boolean) {
  const [{ indice, volta }, setOnde] = useState({ indice: 0, volta: 0 });
  const [modo, setModo] = useState<Modo>("segue");
  const passo = PASSOS[indice];
  const andando = livre && (modo === "segue" || (modo === "fica" && indice < ultimoPasso(passo.cena)));

  useEffect(() => {
    if (!andando) return;
    const id = setTimeout(
      () => setOnde((onde) => (onde.indice + 1 < PASSOS.length ? { ...onde, indice: onde.indice + 1 } : { indice: 0, volta: onde.volta + 1 })),
      passo.ms,
    );
    return () => clearTimeout(id);
  }, [andando, indice, passo.ms]);

  return {
    passo,
    volta,
    andando,
    seguindo: modo === "segue",
    escolhe(cena: number) {
      setOnde((onde) => ({ ...onde, indice: primeiroPasso(cena) }));
      setModo("fica");
    },
    alterna: () => setModo(modo === "segue" ? "pausa" : "segue"),
  };
}

export type Roteiro = ReturnType<typeof useRoteiro>;

const RESPIRO = 4000;

/** Tem alguém digitando no formulário? Vale até alguns segundos depois da última tecla. */
export function useDigitando() {
  const [digitando, setDigitando] = useState(false);
  useEffect(() => {
    let id = 0;
    const aoDigitar = () => {
      setDigitando(true);
      window.clearTimeout(id);
      id = window.setTimeout(() => setDigitando(false), RESPIRO);
    };
    document.addEventListener("input", aoDigitar);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("input", aoDigitar);
    };
  }, []);
  return digitando;
}
