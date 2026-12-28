import type { Segmento } from "../../../(marketing)/_home/jornada/segmentos";
import { doMes } from "./desenhos/agenda";
import type { Desenho } from "./desenhos/base";
import { doQuadro } from "./desenhos/crm";
import { doAtendente } from "./desenhos/equipe";
import { daLista } from "./desenhos/lista";
import { daHora } from "./desenhos/relogio";
import type { Passo } from "./roteiro";

/** `hora` e `dia` são os do aparelho: "21:47" e "2026-12-28". */
export type Agora = { hora: string; dia: string; conversa: Segmento };

/** O aceno, ato a ato. */
const MAO = [0, 1, -1, 1, -1, 0];
/** Quantas pessoas da lista já responderam, ato a ato. */
const RESPOSTAS = [0, 0, 3, 6];

/** O que os blocos formam em cada ato. */
export function desenhoDe({ chave, ato }: Passo, { hora, dia, conversa }: Agora): Desenho {
  switch (chave) {
    case "agente":
      return daHora(hora);
    case "agenda":
      return doMes(dia, ato > 0);
    case "crm":
      return doQuadro(conversa.contato, ato);
    case "equipe":
      return doAtendente(conversa.atendente, MAO[ato]);
    case "disparos":
      return daLista({ entregue: ato > 0, respostas: RESPOSTAS[ato] });
  }
}

/** Um balão em volta dos blocos. `minha` é o que sai do negócio, e `nota` é aviso do painel. */
export type Fala = { texto: string; minha?: boolean; quem?: string; nota?: boolean };
type Falas = { alto: Fala[]; baixo: Fala[] };

const NADA: Fala[] = [];

/** O que se lê em volta dos blocos em cada ato. A mesma pessoa atravessa as cenas. */
export function falasDe({ chave, ato }: Passo, { pergunta, resposta, escolha, contato, atendente }: Segmento): Falas {
  const so = (vale: boolean, fala: Fala) => (vale ? [fala] : NADA);
  switch (chave) {
    case "agente":
      return { alto: [{ texto: pergunta }], baixo: so(ato > 0, { minha: true, texto: resposta }) };
    case "agenda":
      return {
        alto: [{ texto: escolha }],
        baixo: so(ato > 0, { minha: true, texto: "Marcado: amanhã, às 9h. Eu lembro você antes." }),
      };
    case "crm": {
      const avisos = ["", `${contato} marcou para amanhã`, `${contato} compareceu`, `A equipe fechou com ${contato}`];
      return { alto: NADA, baixo: so(ato > 0, { nota: true, texto: avisos[ato] }) };
    }
    case "equipe":
      return {
        alto: [{ texto: "Quero falar com uma pessoa." }],
        baixo: so(ato > 0, {
          minha: true,
          quem: `${atendente}, da equipe`,
          texto: `Oi, ${contato}! Já li a conversa toda. Como posso ajudar?`,
        }),
      };
    case "disparos":
      return {
        alto: [{ minha: true, texto: "Oi! Abrimos horários novos esta semana. Quer garantir o seu?" }],
        baixo: [...so(ato > 1, { texto: "Quero sim!" }), ...so(ato > 2, { texto: "Tem na sexta?" })],
      };
  }
}
