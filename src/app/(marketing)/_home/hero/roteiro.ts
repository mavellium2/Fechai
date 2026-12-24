import { CHAVES, SEGMENTOS } from "../jornada/segmentos";

/** O roteiro do hero: cada conversa passa por "digitando" e "pronto". */
export const ROTEIRO = CHAVES.flatMap((chave) => [
  { chave, estado: "digitando" as const, ms: 2300 },
  { chave, estado: "pronto" as const, ms: 3600 },
]);

/** Quem pediu menos movimento vê a primeira conversa já respondida. */
export const PASSO_PARADO = ROTEIRO.findIndex((passo) => passo.estado === "pronto");

export const conversaDo = (passo: number) => SEGMENTOS[ROTEIRO[passo].chave];
