import { isValidCNPJ, onlyDigits } from "./br-lead";

/**
 * Dados públicos de uma empresa pelo CNPJ (BrasilAPI, sem chave). Roda no
 * cliente, como a busca de CEP, e **nunca lança**: sem resposta, a pessoa
 * preenche à mão. O cadastro público não traz nascimento de sócio.
 */

const TIMEOUT_MS = 10_000;

export type Company = {
  legalName: string;
  tradeName: string;
  /** Data de abertura, "AAAA-MM-DD". */
  foundedOn: string;
  zipCode: string;
  street: string;
  addressNumber: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  partners: string[];
  /** Principal primeiro; código com 7 dígitos. */
  cnaes: { code: string; description: string }[];
  companyData: { size: string; legalNature: string; shareCapital: number | null; simples: boolean | null };
  /** "ATIVA", "BAIXADA"… */
  status: string;
};

export function parseCompany(data: Record<string, unknown>): Company | null {
  const text = (key: string) => (typeof data[key] === "string" ? (data[key] as string).replace(/\s+/g, " ").trim() : "");
  if (!text("razao_social")) return null;
  const type = text("descricao_tipo_de_logradouro");
  const street = text("logradouro");
  const partners = Array.isArray(data.qsa) ? data.qsa : [];
  // A BrasilAPI manda o código como número e, sem secundários, um item de código 0.
  const cnae = (code: unknown, description: unknown) => (Number(code) > 0
    ? [{ code: String(code).padStart(7, "0"), description: typeof description === "string" ? description.trim() : "" }]
    : []);
  const secondary = Array.isArray(data.cnaes_secundarios) ? data.cnaes_secundarios : [];
  return {
    legalName: text("razao_social"),
    tradeName: text("nome_fantasia"),
    foundedOn: text("data_inicio_atividade"),
    zipCode: onlyDigits(text("cep")),
    street: street && type && !street.toUpperCase().includes(type.toUpperCase()) ? `${type} ${street}` : street,
    addressNumber: text("numero"),
    complement: text("complemento"),
    neighborhood: text("bairro"),
    city: text("municipio"),
    state: text("uf").toUpperCase(),
    // 1 = sócio que é empresa: não é gente para a equipe.
    partners: partners.flatMap((partner) => (typeof partner?.nome_socio === "string" && partner.identificador_de_socio !== 1 ? [partner.nome_socio.trim()] : [])),
    status: text("descricao_situacao_cadastral"),
    cnaes: [...cnae(data.cnae_fiscal, data.cnae_fiscal_descricao), ...secondary.flatMap((item) => cnae(item?.codigo, item?.descricao))],
    companyData: {
      size: text("porte"),
      legalNature: text("natureza_juridica"),
      shareCapital: typeof data.capital_social === "number" ? Math.round(data.capital_social * 100) : null,
      simples: typeof data.opcao_pelo_simples === "boolean" ? data.opcao_pelo_simples : null,
    },
  };
}

export async function lookupCnpj(cnpj: string): Promise<Company | null> {
  const digits = onlyDigits(cnpj);
  if (!isValidCNPJ(digits)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${digits}`, { signal: controller.signal });
    return response.ok ? parseCompany((await response.json()) as Record<string, unknown>) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
