import type { PeriodKey } from "@/modules/reports/service";

/** Chave do filtro de unidade que volta a mostrar todas as da pessoa. */
export const ALL_UNITS = "todas";

const PERIODS: PeriodKey[] = ["hoje", "7", "30", "mes", "ano", "tudo"];
// A aba "Afiliados" só existe para quem está no programa — o filtro abaixo
// remove a opção de quem não é afiliado, e a página cai na visão padrão se
// alguém digitar ?visao=afiliados na URL sem ter cadastro.
const VIEWS = ["operacional", "financeiro", "leads", "campanhas", "satisfacao", "mensal", "afiliados"] as const;
export type View = (typeof VIEWS)[number];

export type ReportSearch = {
  periodo?: string; de?: string; ate?: string; visao?: string; mes?: string; nota?: string;
  agente?: string; secao?: string; ordem?: string; disparo?: string; unidade?: string;
};
export type CampaignSection = "disparos" | "anuncios";

export function parsePeriod(periodo: string | undefined): PeriodKey {
  return (PERIODS as string[]).includes(periodo ?? "") ? (periodo as PeriodKey) : "30";
}

/** A visão que a pessoa pode abrir de fato, a partir do que veio na URL. */
export function resolveView(
  visao: string | undefined,
  access: { affiliateOnly: boolean; isAffiliate: boolean; hasMonth: boolean; restrictedUnits: boolean },
): View {
  // Quem só afilia tem uma aba só — as outras medem o agente, que essa conta
  // não usa. É também o padrão ao abrir /relatorios sem `?visao=`.
  if (access.affiliateOnly) return "afiliados";
  const requested = (VIEWS as readonly string[]).includes(visao ?? "") ? (visao as View) : "operacional";
  if (requested === "afiliados") return access.isAffiliate ? "afiliados" : "operacional";
  if (requested === "mensal" && !access.hasMonth) return "operacional";
  // SEG-07: quem atua só em algumas unidades vê só a visão operacional delas.
  return access.restrictedUnits ? "operacional" : requested;
}

/** Os endereços da tela. Trocar de visão, unidade ou filtro mantém o período. */
export function reportLinks({ period, de, ate, month, unitParam }: {
  period: PeriodKey; de?: string; ate?: string; month: string | null; unitParam: string | null;
}) {
  const periodQuery = () => {
    const qs = new URLSearchParams();
    if (de) qs.set("de", de);
    if (ate) qs.set("ate", ate);
    if (!de) qs.set("periodo", period);
    return qs;
  };
  const viewQuery = (key: string) => {
    const qs = periodQuery();
    qs.set("visao", key);
    if (month) qs.set("mes", month);
    if (unitParam) qs.set("unidade", unitParam);
    return qs;
  };
  const unitHref = (key: string) => {
    const qs = viewQuery("operacional");
    if (key === ALL_UNITS) qs.delete("unidade");
    else qs.set("unidade", key);
    return `/relatorios?${qs}`;
  };
  const viewHref = (key: string) => `/relatorios?${viewQuery(key)}`;

  const campaignHref = (section: string, options: { sort?: string; selected?: string } = {}) => {
    const query = viewQuery("campanhas");
    query.set("secao", section);
    if (options.sort) query.set("ordem", options.sort);
    if (options.selected) query.set("disparo", options.selected);
    return `/relatorios?${query}`;
  };

  // Filtros da lista de satisfação; mantém visão e período.
  const satisfactionHref = ({ nota, agente }: { nota?: string | null; agente?: string | null }) => {
    const qs = periodQuery();
    qs.set("visao", "satisfacao");
    if (nota) qs.set("nota", nota);
    if (agente) qs.set("agente", agente);
    return `/relatorios?${qs.toString()}`;
  };
  const exportHref = () => {
    const qs = periodQuery();
    if (unitParam) qs.set("unidade", unitParam);
    return `/relatorios/export?${qs.toString()}`;
  };
  return { unitHref, viewHref, campaignHref, satisfactionHref, exportHref };
}
export type ReportLinks = ReturnType<typeof reportLinks>;

export function viewDescription(view: View, section: CampaignSection, rangeLabel: string): string {
  switch (view) {
    case "afiliados":
      return "Seus ganhos como afiliado, mês a mês.";
    case "mensal":
      return "O que o Fechai fez no mês: atendimento, avaliações agendadas e comparecimento. Revisado pela Mavellium.";
    case "financeiro":
      return `Retorno estimado do investimento no projeto — ${rangeLabel}.`;
    case "leads":
      return `De onde vêm os leads, o que perguntam e por que não fecham — ${rangeLabel}.`;
    case "campanhas":
      return section === "disparos"
        ? `Envios, respostas e agendamentos dos disparos confirmados no período — ${rangeLabel}.`
        : `De qual anúncio vieram os leads e o que aconteceu com eles — ${rangeLabel}.`;
    case "satisfacao":
      return `O que os contatos acharam do atendimento — ${rangeLabel}.`;
    default:
      return `Acompanhe a evolução da conta — ${rangeLabel}.`;
  }
}
