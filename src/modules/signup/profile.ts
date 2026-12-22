/**
 * O que o /cadastro já preenche na ficha do cliente. Puro.
 *
 * Só entra o que a resposta diz de fato: faixa ("2 a 3") não vira número, e o
 * que não tem campo na ficha fica no bloco "Respostas do cadastro".
 */
import { answerLabels, selectedOf, type Answers } from "./questions";

export type SignupSupplier = { service: "sistema" | "atendimento"; /** null = não usam. */ companyName: string | null };

const EXACT_PROFESSIONALS: Record<string, number> = { so_eu: 1 };
const EXACT_ATTENDANTS: Record<string, number> = { nenhuma: 0, "1": 1 };
/** Quem responde o WhatsApp → "Quem atende" da ficha. "Quem estiver livre" não diz quem. */
const ATTENDANTS: Record<string, string> = { recepcao: "recepcao", central: "recepcao", dentista_dono: "dono", dono: "dono", crc_comercial: "crc", corretor_proprio: "comercial" };
const ORIGINS: Record<string, string> = { indicacao: "indicacao", google: "inbound", instagram: "inbound", facebook: "inbound", outro: "outro" };
const LEAD_CONTROL: Record<string, string> = { whatsapp: "nenhum", planilha: "planilha", crm: "crm" };
const JOB_ROLES: Record<string, string> = { dono_dentista: "Dono", gerente: "Gestor", recepcao: "Recepção", comercial_crc: "CRC" };

/** Função da ficha para quem se cadastrou; "Outro" não cria função no catálogo. */
export const signupRoleName = (jobFunction: string) => JOB_ROLES[jobFunction] ?? null;

const one = (answers: Answers, key: string) => selectedOf(answers, key)[0] ?? "";

export function signupProfile(input: { segment: string; segmentOther?: string; businessName: string; referralSource: string; answers: Answers }) {
  const { segment, answers } = input;
  const deal = one(answers, "dealTypes");
  const size = one(answers, segment === "odontologia" ? "dentists" : segment === "imobiliaria" ? "brokers" : "teamSize");

  const context: Record<string, string> = {};
  const attendant = ATTENDANTS[one(answers, "whatsappOwner")];
  if (attendant) context.attendants = attendant;
  const control = LEAD_CONTROL[one(answers, "leadStore")];
  if (control) context.relationshipControl = control;
  const pains = answerLabels(segment, answers, "pains");
  if (pains) context.difficulties = pains;
  const origin = ORIGINS[input.referralSource];
  if (origin) context.origin = origin;

  return {
    tradeName: input.businessName,
    niche: segment,
    nicheOther: segment === "outro" ? input.segmentOther ?? null : null,
    specialties: segment === "odontologia" ? selectedOf(answers, "treatments")
      : segment === "imobiliaria" ? (deal === "ambos" ? ["venda", "locacao"] : selectedOf(answers, "dealTypes"))
      : [],
    serviceModel: segment === "odontologia" ? one(answers, "serviceModel") || null : null,
    professionalCount: EXACT_PROFESSIONALS[size] ?? null,
    attendantCount: EXACT_ATTENDANTS[one(answers, "attendants")] ?? null,
    context,
  };
}

/** O software de agenda (clínica) ou o CRM (imobiliária) que usam hoje. */
export function signupSuppliers(segment: string, answers: Answers): SignupSupplier[] {
  if (segment === "odontologia" && one(answers, "agenda")) {
    return [{ service: "sistema", companyName: one(answers, "agenda") === "software" ? answerLabels(segment, answers, "agendaSoftware") : null }];
  }
  if (segment === "imobiliaria" && one(answers, "leadStore")) {
    return [{ service: "atendimento", companyName: one(answers, "leadStore") === "crm" ? answerLabels(segment, answers, "crm") : null }];
  }
  return [];
}
