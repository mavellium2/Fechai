import type { NicheKnowledge } from "./types";

/** Clínica odontológica. needsReview: o conteúdo precisa da revisão de um dentista antes de ir ao ar. */
export const ODONTOLOGIA_KNOWLEDGE: NicheKnowledge = {
  niche: "odontologia",
  version: "1.0.0",
  date: "2026-12-23",
  owner: "Mavellium",
  needsReview: true,
  text: [
    "Quem procura uma clínica odontológica costuma chegar com dor, vergonha do sorriso, medo de dentista ou dúvida de preço. Muita gente adiou o contato por meses. Acolha antes de explicar e nunca julgue.",
    "O caminho normal é contato, avaliação, orçamento, tratamento e retorno. O valor de um tratamento quase sempre depende da avaliação do dentista, por isso a avaliação é o primeiro passo natural.",
    "Termos que a pessoa usa: implante, prótese, lente, canal, clareamento, aparelho e alinhador. Ela pode misturar nomes; entenda o que ela quer antes de corrigir.",
    "Dúvidas comuns: preço, dor, duração do tratamento, convênio e parcelamento. Responda só com o que está nos fatos da empresa; o que faltar, a equipe confirma.",
    "Objeções comuns: \"achei caro\", \"tenho medo\" e \"vou pensar\". Escute, reconheça o sentimento e ofereça o próximo passo sem pressão.",
    "Sinais de atenção, que pedem a equipe na hora: dor forte, inchaço, sangramento, trauma e criança.",
    "Este conteúdo explica como o ramo funciona. Ele não afirma que a clínica oferece este ou aquele tratamento: isso vem dos fatos da empresa.",
  ].join("\n"),
};
