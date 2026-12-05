import { z } from "zod";

/**
 * Empresas e softwares que atendem os clientes. A empresa é cadastrada uma vez e
 * vale para todos; o vínculo guarda o período e por que saíram. Importável por
 * client component.
 */

export const SERVICES = [
  { value: "marketing", label: "Marketing", company: "Empresa", none: "Não têm empresa de marketing", hint: "Quem cuida do marketing." },
  { value: "trafego", label: "Tráfego pago", company: "Empresa", none: "Não fazem tráfego pago", hint: "Quem roda os anúncios." },
  { value: "sistema", label: "Sistema de gestão", company: "Software", none: "Não usam sistema de gestão", hint: "Agenda, prontuário, financeiro." },
  { value: "atendimento", label: "Atendimento e CRM", company: "Software", none: "Não usavam software", hint: "O que usavam para atender e vender, antes do Fechai ou junto com ele." },
] as const;
export type Service = (typeof SERVICES)[number]["value"];
export const serviceOf = (value: string) => SERVICES.find((item) => item.value === value);
export const serviceLabel = (value: string) => serviceOf(value)?.label ?? value;

/** Campo de texto livre que existia antes deste cadastro: aparece até ser cadastrado. */
export const LEGACY_FIELDS: Partial<Record<Service, [name: string, contact?: string]>> = {
  marketing: ["marketingCompany", "marketingContact"],
  trafego: ["trafficCompany", "trafficContact"],
  sistema: ["managementSystem"],
};

/** "Tegbe" e "tégbe " são a mesma empresa. */
export const supplierKey = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const text = (max: number) => z.string().trim().max(max, `No máximo ${max} caracteres`);
const optional = (max: number) => text(max).transform((value) => value || null);
const month = z.string().regex(/^((19|20)\d\d-(0[1-9]|1[0-2]))?$/, "Mês inválido").transform((value) => value || null);

export const contactSchema = z.object({
  name: text(80).min(1, "Informe o nome do contato"),
  role: optional(60),
  phone: z.string().transform((value) => value.replace(/\D/g, "")).refine((value) => value === "" || value.length === 10 || value.length === 11, "Telefone com DDD").transform((value) => value || null),
  email: text(120).refine((value) => value === "" || z.string().email().safeParse(value).success, "E-mail inválido").transform((value) => value.toLowerCase() || null),
});
export type SupplierContact = z.output<typeof contactSchema>;

export function parseContacts(stored: unknown): SupplierContact[] {
  return Array.isArray(stored) ? stored.filter((item): item is SupplierContact => Boolean(item) && typeof item.name === "string") : [];
}

export const companySchema = z.object({
  name: text(120).min(1, "Informe o nome"),
  // Só http(s): vira link na tela.
  website: text(200).refine((value) => value === "" || /^https?:\/\/\S+$/i.test(value), "Cole um link que comece com https://").transform((value) => value || null),
  instagram: optional(60),
  notes: optional(600),
  contacts: z.array(contactSchema).max(10, "No máximo 10 contatos"),
});
export type CompanyInput = z.input<typeof companySchema>;

export const linkSchema = z.object({
  id: z.string().nullable(),
  service: z.enum(["marketing", "trafego", "sistema", "atendimento"]),
  /** O cliente não tem ninguém nesse serviço. */
  none: z.boolean(),
  companyName: text(120),
  /** Contato novo da empresa, se informado. */
  contact: contactSchema.nullable(),
  startedOn: month,
  ended: z.boolean(),
  endedOn: month,
  endReason: optional(600),
  note: optional(300),
  /** Por que saíram do anterior, quando este o substitui. */
  replacedReason: optional(600),
}).superRefine((value, context) => {
  const issue = (message: string) => context.addIssue({ code: "custom", message });
  if (!value.none && !value.companyName) issue("Informe o nome");
  if (value.ended && !value.endedOn) issue("Informe quando saíram");
  if (value.ended && value.startedOn && value.endedOn && value.endedOn < value.startedOn) issue("A saída é anterior à entrada");
});
export type LinkInput = z.input<typeof linkSchema>;

export const monthLabel = (value: string) => `${value.slice(5)}/${value.slice(0, 4)}`;

export function periodLabel(link: { startedOn: string | null; endedOn: string | null }) {
  if (link.endedOn) return link.startedOn ? `de ${monthLabel(link.startedOn)} a ${monthLabel(link.endedOn)}` : `até ${monthLabel(link.endedOn)}`;
  return link.startedOn ? `desde ${monthLabel(link.startedOn)}` : "";
}

export type ClientSupplierRow = {
  id: string; service: string; startedOn: string | null; endedOn: string | null; endReason: string | null; note: string | null;
  company: { id: string; name: string; website: string | null; contacts: SupplierContact[] } | null;
};

/** Por serviço: o de agora e os anteriores, do mais recente ao mais antigo. */
export function byService(rows: ClientSupplierRow[]) {
  return SERVICES.map((service) => {
    const own = rows.filter((row) => row.service === service.value);
    return { ...service, current: own.find((row) => !row.endedOn) ?? null, past: own.filter((row) => row.endedOn).sort((a, b) => b.endedOn!.localeCompare(a.endedOn!)) };
  });
}
export const supplierName = (row: ClientSupplierRow) => row.company?.name ?? serviceOf(row.service)?.none ?? "Nenhum";
