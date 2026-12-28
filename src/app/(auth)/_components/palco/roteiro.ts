/** O que o painel mostra, na ordem. `tempos` é quanto dura cada ato da cena, em ms. */
export const CENAS = [
  {
    chave: "agente",
    nome: "Agente",
    frase: "Quem chamar agora já tem resposta.",
    apoio: "O seu agente atende no WhatsApp a qualquer hora, inclusive nesta.",
    tempos: [1800, 5000],
  },
  {
    chave: "agenda",
    nome: "Agenda",
    frase: "A conversa já sai com hora marcada.",
    apoio: "O agente vê os horários livres, grava na sua agenda e lembra a pessoa antes.",
    tempos: [2200, 4400],
  },
  {
    chave: "crm",
    nome: "CRM",
    frase: "No CRM, o cartão anda sozinho.",
    apoio: "A conversa e a agenda mudam a etapa de cada contato. Para a equipe, sobra fechar.",
    tempos: [2000, 1700, 1700, 2900],
  },
  {
    chave: "equipe",
    nome: "Equipe",
    // O espaço que não quebra mantém "de gente" na mesma linha.
    frase: "Quando é caso de\u00a0gente, a equipe assume.",
    apoio: "O agente chama com um resumo, e o atendente segue sem pedir para repetir nada.",
    tempos: [2200, 450, 450, 450, 450, 3200],
  },
  {
    chave: "disparos",
    nome: "Disparos",
    frase: "Chame a lista inteira de uma vez.",
    apoio: "Você revisa e confirma antes do envio. Quem responde já volta para a conversa.",
    tempos: [1900, 2000, 1500, 3000],
  },
] as const;

/** O cadastro fala com quem ainda não tem um agente. */
export const NO_CADASTRO = {
  frase: "Amanhã, a esta hora, o seu agente já atende.",
  apoio: "Você conta como é o seu negócio, conecta o WhatsApp e ele começa a atender.",
};

export type Passo = { chave: (typeof CENAS)[number]["chave"]; cena: number; ato: number; ms: number };

/** Todos os atos em fila, uma cena depois da outra. */
export const PASSOS: readonly Passo[] = CENAS.flatMap(({ chave, tempos }, cena) =>
  tempos.map((ms, ato) => ({ chave, cena, ato, ms })),
);

export const primeiroPasso = (cena: number) => PASSOS.findIndex((passo) => passo.cena === cena);
/** O fim de uma cena, com tudo o que ela conta à vista. */
export const ultimoPasso = (cena: number) => PASSOS.findLastIndex((passo) => passo.cena === cena);
