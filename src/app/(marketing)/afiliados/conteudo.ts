import { formatBRLWhole } from "@/lib/format";
import {
  bpsToPercentLabel,
  commissionOf,
  COMMISSION_HOLD_DAYS,
  COMMISSION_TIERS,
  DEFAULT_COMMISSION_BPS,
  MAX_COMMISSION_BPS,
  MIN_PAYOUT_CENTS,
  REFERRAL_COOKIE_DAYS,
  tierFor,
} from "@/modules/affiliates/config";
import { PLANOS_PAGOS, TESTE } from "../_components/content";

/**
 * Textos da página de afiliados que também viram dado estruturado (JSON-LD) e
 * `/llms.txt`. Percentual, prazo e valor mínimo saem das regras do programa: mudou a
 * regra, mudou a página.
 */

/** O plano dos exemplos: o mesmo que a página inicial recomenda. */
export const PLANO_EXEMPLO = PLANOS_PAGOS.find((plano) => plano.highlight) ?? PLANOS_PAGOS[0];

/** O que um cliente rende por mês, com a comissão de quem tem `clientes` ativos. */
export const porClienteEm = (precoCents: number, clientes: number) =>
  commissionOf(precoCents, tierFor(clientes).bps);

/** O simulador abre onde a escada do topo termina: doze clientes no mesmo plano. */
export const CARTEIRA_INICIAL = { clientes: 12, centavosPorCliente: porClienteEm(PLANO_EXEMPLO.priceCents, 12) };

const ENTRADA = bpsToPercentLabel(DEFAULT_COMMISSION_BPS);
const TETO = bpsToPercentLabel(MAX_COMMISSION_BPS);
const MINIMO = formatBRLWhole(MIN_PAYOUT_CENTS);

/** Do primeiro ao último, como se sobe. `ate` é o cliente antes do próximo nível. */
export const NIVEIS = [...COMMISSION_TIERS].reverse().map(({ label, bps, minSales }, i, niveis) => ({
  nome: label,
  bps,
  comissao: bpsToPercentLabel(bps),
  de: Math.max(1, minSales),
  ate: niveis[i + 1] ? niveis[i + 1].minSales - 1 : null,
}));

const lista = new Intl.ListFormat("pt-BR", { style: "long", type: "conjunction" });
/** "10% a partir de 5, 15% a partir de 25 e 20% a partir de 100" */
const ESCALA = lista.format(NIVEIS.slice(1).map(({ comissao, de }) => `${comissao} a partir de ${de}`));

/** Resposta curta a "como funciona o programa": subtítulo, descrição da página e `/llms.txt`. */
export const RESUMO = `Cada negócio que assina o fechai pelo seu link rende de ${ENTRADA} a ${TETO} da mensalidade para você, todo mês, enquanto continuar assinando.`;

export const PASSOS_AFILIADO = [
  {
    title: "Copie o seu link",
    desc: `Ele fica na aba Afiliado, que abre depois da configuração inicial da conta. Quem entra por ele fica registrado por ${REFERRAL_COOKIE_DAYS} dias.`,
  },
  {
    title: "Veja quem assinou",
    desc: `Cada indicação mostra em que ponto está: criou conta, assinou ou cancelou. Antes de pagar, a pessoa testa por ${TESTE.trialDays} dias.`,
  },
  {
    title: "Receba por Pix",
    desc: `Cada mensalidade paga gera uma comissão. Ela fica ${COMMISSION_HOLD_DAYS} dias em análise e, a partir de ${MINIMO} liberados, é paga na sua chave Pix.`,
  },
] as const;

/** O que cada passo filma. Arquivos em `public/landing/`. */
export const FILMES_AFILIADO = ["afiliado-link", "afiliado-quem", "afiliado-pix"] as const;

export const PERGUNTAS_AFILIADOS: readonly { q: string; a: string }[] = [
  {
    q: "Preciso ser cliente do fechai para ser afiliado?",
    a: "Não. A conta é grátis e já vem com o seu link de indicação, que aparece no painel depois da configuração inicial. Ela também dá direito ao teste do fechai, se você quiser conhecer o produto antes de indicar.",
  },
  {
    q: "A comissão é só na primeira compra?",
    a: "Não. Você recebe uma porcentagem de cada mensalidade paga, todo mês, enquanto o cliente continuar assinando.",
  },
  {
    q: "Quanto é a comissão?",
    a: `Começa em ${ENTRADA} e sobe com a quantidade de clientes ativos: ${ESCALA}. Vale para qualquer plano. Ao subir de nível, o percentual novo vale para as próximas mensalidades de todos os seus clientes, inclusive os antigos.`,
  },
  {
    q: "E se um cliente cancelar?",
    a: "Você deixa de receber pelas mensalidades seguintes dele, e ele sai da contagem do seu nível. As comissões das mensalidades que ele já pagou continuam suas.",
  },
  {
    q: "Quando e como eu recebo?",
    a: `Cada comissão fica ${COMMISSION_HOLD_DAYS} dias em análise, o prazo em que o pagamento do cliente ainda pode ser estornado. Depois o valor é liberado. A partir de ${MINIMO} liberados, o pagamento é feito por Pix, na chave que você cadastra no painel.`,
  },
  {
    q: "Por quanto tempo o meu link vale?",
    a: `O link não vence. Quem entra por ele fica registrado por ${REFERRAL_COOKIE_DAYS} dias: se criar a conta nesse prazo, a indicação é sua. Se a pessoa abrir links de afiliados diferentes, vale o primeiro.`,
  },
  {
    q: "Como eu acompanho as minhas indicações?",
    a: "Na aba Afiliado do painel. Ela mostra quem criou conta, quem assinou e quem cancelou, quanto falta para o próximo nível e a situação de cada comissão.",
  },
  {
    q: "Tem custo ou meta mínima?",
    a: "Nenhum dos dois. Também não há limite de indicações, e passar um tempo sem indicar não muda o que os seus clientes já rendem.",
  },
];

/** Onde a indicação nasce: o que se ouve, e de quem. São exemplos, não depoimentos. */
export const DEIXAS = [
  { fala: "Fecho a loja às seis e acordo com vinte mensagens sem resposta.", quem: "Um cliente da sua agência" },
  { fala: "O site novo trouxe gente. Agora falta alguém para responder.", quem: "O dono do site que você fez" },
  { fala: "Passo o dia no WhatsApp e não sobra hora para trabalhar.", quem: "Alguém da sua mentoria" },
  { fala: "Como é que vocês respondem tão rápido?", quem: "Um vizinho de ramo, se você já usa o fechai" },
] as const;
