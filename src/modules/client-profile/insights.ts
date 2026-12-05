import { z } from "zod";
import { calendarDateLabel, isPastDate } from "@/lib/calendar-date";
import { formatBRL } from "@/lib/format";

/**
 * O que a Mavellium precisa entender do negócio: por que compraram, oferta e público, como atendem
 * e o ponto de partida. Campo novo é só uma entrada aqui: a tela, a validação,
 * o histórico e o Perfil saem desta lista. Fica em `TenantProfile.context`, como
 * texto (várias escolhas separadas por vírgula). Importável por client component.
 */

export type Option = { value: string; label: string };
export type InsightKind = "text" | "area" | "choice" | "multi" | "money" | "number" | "percent" | "date" | "link";
export type InsightField = { key: string; label: string; kind: InsightKind; options?: Option[]; placeholder?: string };
export type InsightSection = { title: string; groups: { title: string; fields: InsightField[] }[] };
export const INSIGHT_KEYS = ["purchase", "market", "service", "baseline"] as const;
export type InsightKey = (typeof INSIGHT_KEYS)[number];

const options = (...pairs: [string, string][]): Option[] => pairs.map(([value, label]) => ({ value, label }));
const CHANNELS = options(["whatsapp", "WhatsApp"], ["telefone", "Telefone"], ["instagram", "Instagram"], ["presencial", "Presencial"], ["email", "E-mail"], ["site", "Site"]);
/** Em várias escolhas, "nenhum" não convive com as outras. */
const NONE = "nenhum";

export const INSIGHTS: Record<InsightKey, InsightSection> = {
  purchase: {
    title: "Por que fecharam",
    groups: [
      { title: "A decisão", fields: [
        { key: "buyReasons", label: "Por que fecharam com a gente", kind: "multi", options: options(["demora", "Demora para responder"], ["volume", "Mensagens demais para a equipe"], ["fora_horario", "Atender fora do horário"], ["faltas", "Faltas e confirmações"], ["orcamentos", "Orçamentos parados"], ["organizacao", "Organizar o atendimento"], ["numeros", "Enxergar resultados"], ["confianca", "Confiança ou indicação"], ["outro", "Outro motivo"]) },
        { key: "buyBlockers", label: "O que quase impediu", kind: "multi", options: options(["preco", "Preço"], ["medo_ia", "Receio da IA falar com o paciente"], ["equipe", "Resistência da equipe"], ["troca", "Trabalho de trocar de ferramenta"], ["integracao", "Integração com o sistema deles"], ["resultado", "Dúvida sobre o resultado"], ["tempo", "Falta de tempo para implantar"], ["decisor", "Convencer quem decide"], ["outro", "Outro receio"], [NONE, "Nada, fecharam direto"]) },
        { key: "buyReasonNotes", label: "Nas palavras deles", kind: "area", placeholder: "A dor, o que disseram quando fecharam" },
        { key: "buyBlockerNotes", label: "Como o receio apareceu e o que resolveu", kind: "area", placeholder: "A objeção e o que fez fechar mesmo assim" },
      ] },
      { title: "Para o ICP", fields: [
        { key: "idealFit", label: "Queremos mais clientes assim?", kind: "choice", options: options(["sim", "Sim, é o perfil que queremos"], ["em_parte", "Em parte"], ["nao", "Não"]) },
        { key: "idealFitNotes", label: "Por quê", kind: "area", placeholder: "O que torna fácil ou difícil atender um cliente assim" },
      ] },
    ],
  },
  market: {
    title: "Oferta e público",
    groups: [
      { title: "Quem são", fields: [
        { key: "about", label: "Sobre a empresa", kind: "area", placeholder: "O que fazem, a história, o que os donos contam com orgulho" },
        { key: "differentials", label: "Diferenciais", kind: "area", placeholder: "Por que escolhem eles e não o vizinho" },
        { key: "competitors", label: "Concorrentes", kind: "area", placeholder: "Quem disputa o mesmo público na região" },
      ] },
      { title: "O que vendem", fields: [
        { key: "mainServices", label: "Carro-chefe", kind: "text", placeholder: "O que mais vende hoje" },
        { key: "growthServices", label: "O que querem vender mais", kind: "text", placeholder: "Onde querem crescer" },
        { key: "insurers", label: "Convênios aceitos", kind: "text", placeholder: "Quais, ou “nenhum”" },
        { key: "ticket", label: "Ticket médio", kind: "money" },
        { key: "revenueRange", label: "Faturamento mensal", kind: "choice", options: options(["ate_30", "Até R$ 30 mil"], ["30_80", "R$ 30 a 80 mil"], ["80_200", "R$ 80 a 200 mil"], ["200_500", "R$ 200 a 500 mil"], ["mais_500", "Mais de R$ 500 mil"]) },
        { key: "payments", label: "Formas de pagamento", kind: "multi", options: options(["pix", "Pix ou dinheiro"], ["cartao", "Cartão"], ["boleto", "Boleto"], ["financiamento", "Financiamento"], ["parcelamento", "Parcelamento próprio"], ["convenio", "Convênio"]) },
        { key: "rooms", label: "Consultórios ou salas", kind: "number" },
      ] },
      { title: "Para quem vendem", fields: [
        { key: "audience", label: "Perfil de quem compra", kind: "area", placeholder: "Quem é, o que procura, o que pesa na decisão" },
        { key: "ageRanges", label: "Faixas de idade", kind: "multi", options: options(["criancas", "Crianças e adolescentes"], ["18_30", "18 a 30"], ["31_45", "31 a 45"], ["46_60", "46 a 60"], ["60_mais", "Mais de 60"]) },
        { key: "region", label: "Região que atendem", kind: "text", placeholder: "Bairros ou cidades de onde vem o público" },
      ] },
      { title: "Presença na internet", fields: [
        { key: "website", label: "Site", kind: "link", placeholder: "https://" },
        { key: "companyInstagram", label: "Instagram da empresa", kind: "text", placeholder: "@perfil" },
        { key: "googleProfile", label: "Perfil no Google", kind: "link", placeholder: "https://" },
        { key: "googleRating", label: "Nota no Google", kind: "text", placeholder: "Ex.: 4,8 com 320 avaliações" },
      ] },
    ],
  },
  service: {
    title: "Atendimento",
    groups: [
      { title: "Como atendem hoje", fields: [
        { key: "channels", label: "Canais de atendimento", kind: "multi", options: CHANNELS },
        { key: "firstChannel", label: "Canal do primeiro contato", kind: "choice", options: CHANNELS },
        { key: "attendants", label: "Quem atende", kind: "multi", options: options(["dono", "Dono"], ["recepcao", "Recepção"], ["crc", "CRC"], ["comercial", "Equipe comercial"], ["terceirizado", "Terceirizado"]) },
        { key: "responseTime", label: "Tempo médio de resposta", kind: "choice", options: options(["minutos", "Em minutos"], ["ate_1h", "Até 1 hora"], ["ate_4h", "Até 4 horas"], ["mesmo_dia", "No mesmo dia"], ["mais_1_dia", "Mais de 1 dia"]) },
      ] },
      { title: "Como cuidam do relacionamento", fields: [
        { key: "confirmation", label: "Confirmação de consultas", kind: "choice", options: options(["nao_faz", "Não fazem"], ["ligacao", "Por ligação"], ["mensagem_manual", "Mensagem manual"], ["automatica", "Automática"]) },
        { key: "budgetFollowUp", label: "Acompanhamento de orçamentos", kind: "choice", options: options(["nao_faz", "Não fazem"], ["as_vezes", "Às vezes"], ["sempre", "Sempre"]) },
        { key: "followUpOwner", label: "Quem acompanha", kind: "text", placeholder: "Nome ou cargo" },
        { key: "afterCare", label: "Pós-atendimento", kind: "multi", options: options(["retorno", "Retorno"], ["pesquisa", "Pesquisa de satisfação"], ["manutencao", "Lembrete de manutenção"], [NONE, "Nenhum"]) },
        { key: "noShowRecovery", label: "Recuperação de faltosos", kind: "choice", options: options(["nao_faz", "Não fazem"], ["as_vezes", "Às vezes"], ["rotina", "É rotina"]) },
        { key: "campaigns", label: "Campanhas que fazem", kind: "multi", options: options(["aniversario", "Aniversário"], ["reativacao", "Reativação"], ["promocoes", "Promoções"], [NONE, "Nenhuma"]) },
      ] },
      { title: "Controle", fields: [
        { key: "relationshipControl", label: "Onde controlam o relacionamento", kind: "choice", options: options(["crm", "CRM"], ["planilha", "Planilha"], ["caderno", "Caderno"], [NONE, "Em lugar nenhum"]) },
        { key: "indicators", label: "Indicadores que acompanham", kind: "multi", options: options(["faltas", "Faltas"], ["conversao", "Conversão"], ["faturamento", "Faturamento"], [NONE, "Nenhum"]) },
      ] },
    ],
  },
  baseline: {
    title: "Ponto de partida",
    groups: [
      { title: "Antes do Fechai (estimativas)", fields: [
        { key: "baselineDate", label: "Registrado em", kind: "date" },
        { key: "noShowRate", label: "Taxa de faltas (%)", kind: "percent" },
        { key: "budgetConversion", label: "Orçamentos que fecham (%)", kind: "percent" },
        { key: "newClientsMonth", label: "Clientes novos por mês", kind: "choice", options: options(["ate_20", "Até 20"], ["21_50", "21 a 50"], ["51_100", "51 a 100"], ["101_200", "101 a 200"], ["mais_200", "Mais de 200"]) },
        { key: "lostClients", label: "Clientes que não voltam (%)", kind: "percent" },
        { key: "baselineNotes", label: "De onde vieram os números", kind: "area", placeholder: "Quem informou, em que se baseou" },
      ] },
    ],
  },
};

export const insightFields = (section: InsightKey) => INSIGHTS[section].groups.flatMap((group) => group.fields);
export const ALL_INSIGHT_FIELDS = INSIGHT_KEYS.flatMap(insightFields);

const MAX: Partial<Record<InsightKind, number>> = { text: 160, area: 1000, link: 500 };

/** Valor validado e normalizado, ou null se não serve. Vazio sempre serve. */
function clean(field: InsightField, raw: string): string | null {
  const value = raw.trim();
  if (!value) return "";
  switch (field.kind) {
    case "choice":
      return field.options!.some((item) => item.value === value) ? value : null;
    case "multi": {
      const chosen = value.split(",");
      if (chosen.some((item) => !field.options!.some((option) => option.value === item))) return null;
      const kept = chosen.length > 1 ? chosen.filter((item) => item !== NONE) : chosen;
      return field.options!.map((item) => item.value).filter((item) => kept.includes(item)).join(",");
    }
    case "money":
      return /^\d{1,10}$/.test(value) ? (Number(value) ? String(Number(value)) : "") : null;
    case "number":
      return /^\d{1,5}$/.test(value) ? String(Number(value)) : null;
    case "percent": {
      const number = Number(value.replace(",", "."));
      return /^\d{1,3}([.,]\d)?$/.test(value) && number <= 100 ? String(number).replace(".", ",") : null;
    }
    case "date":
      return isPastDate(value) ? value : null;
    case "link":
      // Só https: o valor vira link na tela.
      return value.length <= MAX.link! && /^https:\/\/\S+$/i.test(value) ? value : null;
    default:
      return value.length <= MAX[field.kind]! ? value : null;
  }
}

export function insightSchema(section: InsightKey) {
  return z.object(Object.fromEntries(insightFields(section).map((field) => [field.key, z.string().max(2000).transform((raw, ctx) => {
    const value = clean(field, raw);
    if (value !== null) return value;
    ctx.addIssue({ code: "custom", message: field.kind === "link" ? `${field.label}: cole um link que comece com https://` : `${field.label}: valor inválido` });
    return z.NEVER;
  })])));
}

/** Texto para a tela e o histórico. */
export function insightText(field: InsightField, value: string): string {
  const option = (item: string) => field.options?.find((candidate) => candidate.value === item)?.label ?? item;
  if (field.kind === "choice") return option(value);
  if (field.kind === "multi") return value.split(",").map(option).join(", ");
  if (field.kind === "money") return formatBRL(Number(value));
  if (field.kind === "percent") return `${value}%`;
  if (field.kind === "date") return calendarDateLabel(value);
  return value;
}
