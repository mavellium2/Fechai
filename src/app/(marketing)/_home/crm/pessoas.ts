import { ETAPAS } from "../jornada/momentos";

/** As etapas da jornada, sem a de entrada: quem escreve é respondido na hora e já está em conversa. */
export const COLUNAS = ETAPAS.slice(1);

export type Pessoa = {
  id: string;
  nome: string;
  /** A mensagem solta que vira a ficha dela, com as quebras de linha da bolha. */
  mensagem: string;
  origem: string;
  /** O próximo contato, no cartão do quadro: quando e para quê. */
  cartao: readonly [string, string];
  /** `coluna` é a posição em `COLUNAS` para onde a pessoa vai naquele momento. */
  historia: readonly { quando: string; oque: string; coluna?: number }[];
  proximo: { quando: string; oque: string; como: string };
};

/** Clínica de exemplo em 20 de agosto. Pessoas, datas e conversas são fictícias. */
export const PESSOAS: readonly Pessoa[] = [
  {
    id: "bento",
    nome: "Bento",
    mensagem: "Quanto fica o clareamento?",
    origem: "Veio de um anúncio no Facebook",
    cartao: ["Hoje", "14:32"],
    historia: [
      { quando: "hoje", oque: "Perguntou do clareamento", coluna: 0 },
      { quando: "hoje", oque: "Recebeu o preço e os horários" },
    ],
    proximo: { quando: "14:32", oque: "Retomada, se parar de responder", como: "O agente chama sozinho" },
  },
  {
    id: "nina",
    nome: "Nina",
    mensagem: "Agora não consigo.\nPode ser depois das férias?",
    origem: "Chamou direto no WhatsApp",
    cartao: ["1 set", "ligação"],
    historia: [
      { quando: "3 ago", oque: "Perguntou sobre aparelho", coluna: 0 },
      { quando: "3 ago", oque: "Pediu para falar depois das férias" },
      { quando: "4 ago", oque: "Camila anotou: prefere ligação" },
    ],
    proximo: { quando: "1 set", oque: "Retomar a conversa", como: "Paulo liga às 10h" },
  },
  {
    id: "teo",
    nome: "Téo",
    mensagem: "Não vou conseguir ir hoje",
    origem: "Veio de um anúncio no Instagram",
    cartao: ["21 ago", "lembrete"],
    historia: [
      { quando: "10 ago", oque: "Perguntou da limpeza", coluna: 0 },
      { quando: "10 ago", oque: "Marcou para o dia 14", coluna: 1 },
      { quando: "14 ago", oque: "Faltou" },
      { quando: "14 ago", oque: "Recebeu um novo convite" },
      { quando: "15 ago", oque: "Remarcou para o dia 21" },
    ],
    proximo: { quando: "21 ago", oque: "Lembrete antes da hora", como: "O agente envia e pede a confirmação" },
  },
  {
    id: "rui",
    nome: "Rui",
    mensagem: "Dá para parcelar?",
    origem: "Veio por indicação da Iara",
    cartao: ["Hoje", "orçamento"],
    historia: [
      { quando: "11 ago", oque: "Escreveu pela primeira vez", coluna: 0 },
      { quando: "11 ago", oque: "Marcou a avaliação", coluna: 1 },
      { quando: "18 ago", oque: "Compareceu", coluna: 2 },
      { quando: "19 ago", oque: "Pediu para parcelar" },
      { quando: "19 ago", oque: "Camila assumiu a conversa" },
    ],
    proximo: { quando: "hoje", oque: "Enviar o orçamento", como: "Camila chama no WhatsApp às 16h" },
  },
  {
    id: "duda",
    nome: "Duda",
    mensagem: "Oi! Ainda tem horário\namanhã de manhã?",
    origem: "Veio de um anúncio no Instagram",
    cartao: ["17 set", "retorno"],
    historia: [
      { quando: "12 mar", oque: "Escreveu às 21h47", coluna: 0 },
      { quando: "12 mar", oque: "Marcou a avaliação", coluna: 1 },
      { quando: "13 mar", oque: "Confirmou e compareceu", coluna: 2 },
      { quando: "17 mar", oque: "Fechou o tratamento", coluna: 3 },
      { quando: "18 mar", oque: "Deu nota 5 ao atendimento" },
      { quando: "4 ago", oque: "Recebeu parabéns de aniversário" },
    ],
    proximo: { quando: "17 set", oque: "Retorno de seis meses", como: "Camila chama no WhatsApp" },
  },
  {
    id: "iara",
    nome: "Iara",
    mensagem: "Faz tempo que não passo aí!",
    origem: "Contato importado da planilha",
    cartao: ["28 ago", "convite"],
    historia: [
      { quando: "2 fev", oque: "Terminou o tratamento", coluna: 3 },
      { quando: "2 fev", oque: "Deu nota 5 ao atendimento" },
      { quando: "30 abr", oque: "Recebeu parabéns de aniversário" },
      { quando: "11 ago", oque: "Indicou o Rui" },
    ],
    proximo: { quando: "28 ago", oque: "Convidar para a limpeza", como: "Paulo chama no WhatsApp" },
  },
];

/** Quem anda pelo quadro na abertura: a mesma pessoa da jornada. */
export const ESTREIA = PESSOAS.find(({ id }) => id === "duda")!;

/** Em que coluna a pessoa está depois de `passo` acontecimentos. */
export function colunaEm({ historia }: Pessoa, passo = historia.length) {
  return historia.slice(0, Math.max(1, passo)).findLast(({ coluna }) => coluna !== undefined)?.coluna ?? 0;
}

/** Coluna e vaga de cada cartão. `passo` só vale para a estreia; as outras já estão no lugar. */
export function quadroEm(passo: number) {
  const ocupadas = COLUNAS.map(() => 0);
  return PESSOAS.map((pessoa) => {
    const coluna = colunaEm(pessoa, pessoa === ESTREIA ? passo : undefined);
    return { pessoa, coluna, vaga: ocupadas[coluna]++ };
  });
}
