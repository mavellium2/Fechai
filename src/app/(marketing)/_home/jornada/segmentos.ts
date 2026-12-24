/** Conversas de exemplo da landing. Nomes, horários e números são fictícios. */

export type Segmento = {
  nome: string;
  contato: string;
  pergunta: string;
  resposta: string;
  /** Resposta do contato em áudio, transcrita. */
  escolha: string;
  compromisso: string;
  lembrete: string;
  confirma: string;
  resumo: string;
  atendente: string;
  retorno: string;
  volta: string;
  funil: readonly [string, string, string, string];
};

export const SEGMENTOS = {
  clinica: {
    nome: "Clínica",
    contato: "Duda",
    pergunta: "Oi! Ainda tem horário amanhã de manhã?",
    resposta: "Oi, Duda! Tem sim: 9h ou 10h30. Qual fica melhor?",
    escolha: "9h tá ótimo!",
    compromisso: "Avaliação",
    lembrete: "Oi, Duda! Passando para lembrar da sua consulta hoje às 9h. Posso confirmar que você vem?",
    confirma: "Confirmo, já tô saindo!",
    resumo: "fez a avaliação e quer combinar o parcelamento.",
    atendente: "Camila",
    retorno: "Oi, Duda! Ficou alguma dúvida sobre o que conversamos? Posso te ajudar.",
    volta: "Vamos fechar! Dá para começar na segunda?",
    funil: ["Contatos atendidos", "Avaliações marcadas", "Compareceram", "Fecharam"],
  },
  imobiliaria: {
    nome: "Imobiliária",
    contato: "Caio",
    pergunta: "Oi! O apartamento da rua das Acácias ainda está disponível?",
    resposta: "Oi, Caio! Está sim. Quer visitar amanhã, às 9h ou às 10h30?",
    escolha: "Às 9h eu consigo!",
    compromisso: "Visita",
    lembrete: "Oi, Caio! Passando para lembrar da sua visita hoje às 9h. Posso confirmar que você vem?",
    confirma: "Confirmado, até já!",
    resumo: "visitou o imóvel e quer negociar o valor.",
    atendente: "Renato",
    retorno: "Oi, Caio! Ficou alguma dúvida sobre o apartamento? Posso te ajudar.",
    volta: "Conversei em casa. Vamos fazer a proposta!",
    funil: ["Contatos atendidos", "Visitas marcadas", "Visitaram", "Fecharam"],
  },
  academia: {
    nome: "Academia",
    contato: "Lia",
    pergunta: "Oi! Dá para fazer uma aula experimental amanhã cedo?",
    resposta: "Oi, Lia! Dá sim: às 9h ou às 10h30. Qual fica melhor?",
    escolha: "9h, por favor!",
    compromisso: "Aula experimental",
    lembrete: "Oi, Lia! Passando para lembrar da sua aula hoje às 9h. Posso confirmar que você vem?",
    confirma: "Vou sim!",
    resumo: "gostou da aula e quer trazer mais duas pessoas.",
    atendente: "Jorge",
    retorno: "Oi, Lia! Ficou alguma dúvida sobre os planos? Posso te ajudar.",
    volta: "Pode fazer a matrícula, começo na segunda!",
    funil: ["Contatos atendidos", "Aulas marcadas", "Compareceram", "Matrículas"],
  },
} as const satisfies Record<string, Segmento>;

export type ChaveSegmento = keyof typeof SEGMENTOS;
export const CHAVES = Object.keys(SEGMENTOS) as ChaveSegmento[];
