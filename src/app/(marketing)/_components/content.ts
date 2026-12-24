import { PLANS } from "@/modules/billing/plans";

/**
 * Conteúdo da landing que também vira dado estruturado (JSON-LD) e `/llms.txt`.
 *
 * Fica num módulo separado por uma razão de SEO, não de organização: o Google
 * exige que o FAQ/HowTo marcado no JSON-LD seja o MESMO texto visível na
 * página. Duas cópias divergentes = rich result removido. Com uma fonte só,
 * não há como divergir. Preço e limite saem de `PLANS`, nunca escritos à mão.
 */

/** WhatsApp de quem vende o fechai: rodapé e "ainda tem dúvida?". */
export const WHATSAPP_CONTATO =
  "https://wa.me/5514991779502?text=Olá!%20Estava%20navegando%20no%20site%20do%20fechai%20e%20gostaria%20de%20tirar%20algumas%20dúvidas.";

const lista = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });

export const TESTE = PLANS.find((plano) => plano.priceCents === 0)!;
export const PLANOS_PAGOS = PLANS.filter((plano) => plano.priceCents > 0);

/** "7 dias grátis, com 100 mensagens e 1 agente": a mesma frase no hero, nos planos e no FAQ. */
export const FRASE_TESTE = `${TESTE.trialDays} dias grátis, com ${TESTE.messagesPerMonth} mensagens e ${TESTE.maxAgents} agente`;

/** Parágrafo-definição: responde "o que é o fechai" fora de contexto, para buscadores e IAs. */
export const DEFINICAO =
  "O fechai é um agente de inteligência artificial que atende o WhatsApp do seu negócio. Ele conversa com as informações que você deu, marca horários, volta a falar com quem sumiu e chama a sua equipe quando precisa. Junto vem um painel com as conversas, a agenda, o CRM e os resultados.";

export const PERGUNTAS: readonly { q: string; a: string }[] = [
  {
    q: "O que é o fechai?",
    a: "É um agente de inteligência artificial que atende o WhatsApp do seu negócio a qualquer hora. O fechai é brasileiro e foi feito para quem recebe dúvidas, pedidos e marcações por mensagem: clínicas, imobiliárias, academias, escolas, prestadores de serviço e lojas.",
  },
  {
    q: "Quanto custa o fechai?",
    a: `Você começa com ${FRASE_TESTE}, sem cartão de crédito. Depois, os planos custam ${lista.format(
      PLANOS_PAGOS.map(
        (plano) =>
          `${plano.priceLabel} por mês (${plano.name}, ${plano.messagesPerMonth.toLocaleString("pt-BR")} mensagens)`,
      ),
    )}. Mensagem é cada resposta que a IA envia.`,
  },
  {
    q: "Preciso saber programar?",
    a: "Não. Você configura conversando: o painel pergunta sobre o seu negócio e monta o agente com as respostas. Depois, para mudar alguma coisa, é só pedir em português.",
  },
  {
    q: "Como ele aprende sobre o meu negócio?",
    a: "Você conta na conversa de configuração ou manda o que já tem: o endereço do site, um PDF, uma foto do cardápio ou da tabela, um áudio. Ele responde com base nesse material. Quando não sabe, avisa a equipe em vez de inventar.",
  },
  {
    q: "Funciona com o meu número atual do WhatsApp?",
    a: "Sim. Você conecta o número lendo um QR code, como no WhatsApp Web, e continua usando o aparelho normalmente. Quem precisa de disparos em massa usa a API oficial da Meta, que ativamos na sua conta.",
  },
  {
    q: "E se ele não souber responder?",
    a: "Ele chama a equipe com um resumo da conversa e a pessoa continua dali. A dúvida também fica registrada em Perguntas: quando alguém responde, a resposta passa a fazer parte do que ele sabe.",
  },
  {
    q: "Ele marca horário sozinho?",
    a: "Sim. Ele consulta os horários livres, combina com a pessoa e grava o compromisso. A agenda conversa com Google Agenda, Apple e Clinicorp, e os lembretes saem sozinhos antes da hora.",
  },
  {
    q: "Posso testar antes de ligar?",
    a: "Pode. O teste é uma conversa dentro do painel, em que você escreve como se fosse um cliente. Ele não envia nada no WhatsApp e não ocupa a agenda.",
  },
  {
    q: "Minha equipe continua atendendo pelo celular?",
    a: "Continua. Quando alguém assume uma conversa, o agente fica em silêncio nela até ser chamado de volta. O aviso chega no grupo da equipe, e responder “assumo” já basta.",
  },
  {
    q: "Os dados dos meus clientes ficam protegidos?",
    a: "Cada conta enxerga apenas as próprias conversas e contatos. Dentro dela, você define o que cada pessoa da equipe pode ver e fazer. As senhas de integrações ficam cifradas.",
  },
];

export const PASSOS = [
  {
    n: "01",
    title: "Conte sobre o seu negócio",
    desc: "Uma conversa guiada pergunta o que falta. Se preferir, mande o site, um PDF, uma foto ou um áudio.",
  },
  {
    n: "02",
    title: "Teste antes de ligar",
    desc: "Escolha o que ele pode fazer e converse como se fosse um cliente. O teste não envia nada no WhatsApp.",
  },
  {
    n: "03",
    title: "Conecte o seu número",
    desc: "Leia um QR code com o celular, como no WhatsApp Web, ou use a API oficial da Meta.",
  },
  {
    n: "04",
    title: "Acompanhe e assuma quando quiser",
    desc: "Toda conversa fica no painel, com resumo. Um clique e a sua equipe continua de onde ele parou.",
  },
] as const;

/** O que vem na conta. Alimenta a seção de recursos, o `featureList` do JSON-LD e o `/llms.txt`. */
export const RECURSOS: readonly { grupo: string; itens: readonly string[] }[] = [
  {
    grupo: "Conversas",
    itens: [
      "WhatsApp por QR code ou pela API oficial da Meta",
      "Instagram Direct e chat no seu site",
      "Entende áudio e responde em áudio",
      "Mais de um agente e mais de um número na mesma conta",
    ],
  },
  {
    grupo: "Agenda",
    itens: [
      "Google Agenda, Apple e Clinicorp",
      "Lembrete antes da hora, com confirmação de presença",
    ],
  },
  {
    grupo: "Equipe",
    itens: [
      "Aviso no grupo com o resumo da conversa",
      "Dúvida sem resposta vira conhecimento novo",
      "Permissões por pessoa e por unidade",
    ],
  },
  {
    grupo: "CRM",
    itens: [
      "Quadro de vendas que avança junto com a conversa",
      "Ficha com origem, histórico e anotações da equipe",
      "Próximo contato com dia, canal e responsável",
      "Etiquetas e motivo de cada perda",
      "Envio dos contatos para o Bitrix24",
    ],
  },
  {
    grupo: "Relacionamento",
    itens: [
      "Retomada em etapas de quem parou de responder",
      "Novo convite para quem faltou",
      "Mensagem de aniversário, de Natal e de Ano Novo",
      "Pesquisa de satisfação depois do atendimento",
    ],
  },
  {
    grupo: "Campanhas e resultados",
    itens: [
      "De qual anúncio veio cada contato",
      "Regras próprias para cada campanha",
      "Disparos com modelos aprovados pela Meta e o custo de cada um",
      "Painel com atendimento, vendas e origem dos contatos",
      "Relatório do mês em PDF",
    ],
  },
];
