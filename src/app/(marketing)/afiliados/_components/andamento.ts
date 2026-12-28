import type { Quadro } from "../../_components/blocos/blocos";
import { DURACAO_S, escadaEm, MESES, mesEm, PARTIDA_S } from "../_blocos/escada";

/** Tempo para ler o título antes de o segundo mês chegar. */
const RESPIRO_S = 0.9;

export type Placar = { mes: number; andando: boolean };
export const COMECO: Placar = { mes: 1, andando: true };
export const FIM: Placar = { mes: MESES, andando: false };

/** O relógio da escada. Só anda enquanto o palco está na tela, porque quem o move é o laço de desenho. */
export function criaAndamento(avisa: (placar: Placar) => void) {
  let segundos = PARTIDA_S;
  let respiro = RESPIRO_S;
  let placar = COMECO;
  let folha: Float32Array | undefined;

  function publica(novo: Placar) {
    if (novo.mes === placar.mes && novo.andando === placar.andando) return;
    placar = novo;
    avisa(novo);
  }

  return {
    /** Pausa, continua ou, se já acabou, volta ao primeiro mês. */
    alterna() {
      if (placar.andando) return publica({ ...placar, andando: false });
      if (segundos >= DURACAO_S) {
        segundos = PARTIDA_S;
        respiro = RESPIRO_S / 2;
      }
      publica({ mes: mesEm(segundos), andando: true });
    },
    anda(dt: number): Quadro & { segue: boolean } {
      if (placar.andando) {
        if (respiro > 0) respiro -= dt;
        else segundos = Math.min(DURACAO_S, segundos + dt);
        publica({ mes: mesEm(segundos), andando: segundos < DURACAO_S });
      }
      const quadro = escadaEm(segundos, folha);
      folha = quadro.blocos;
      return { ...quadro, segue: placar.andando };
    },
  };
}
