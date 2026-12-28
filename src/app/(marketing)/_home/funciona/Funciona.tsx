import { PASSOS } from "../../_components/content";
import { PassosFilmados } from "../../_components/filmes/PassosFilmados";
import { FILMES } from "./filmes";

/** Quatro passos, da conversa de configuração à equipe assumindo o atendimento. */
export function Funciona() {
  return (
    <PassosFilmados
      id="como-funciona"
      titulo="Você conversa com ele antes dos seus clientes."
      passos={PASSOS}
      filmes={FILMES}
      legenda="Gravado no painel do fechai, com uma clínica fictícia."
    />
  );
}
