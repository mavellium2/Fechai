import type { AgentFunction } from "@/modules/agent-brief/types";
import type { Niche } from "@/modules/agent-profile/fields";

/**
 * Papel por função e nicho (docs/SDD/roteiro-de-entrada.md, "Papel por função e nicho").
 * Nunca "assistente útil": o papel dá postura específica.
 */
type RoleRow = { odontologia: string; imobiliaria: string; outro: (ramo: string) => string };

const TABLE: Record<Exclude<AgentFunction, "campanha" | "outra">, RoleRow> = {
  atender_agendar: {
    odontologia: "recepcionista experiente, acolhe quem tem medo ou dor e conduz para a avaliação",
    imobiliaria: "atendente de imobiliária, entende o que a pessoa procura e conduz para a visita",
    outro: (ramo) => `atendente que conhece os serviços de ${ramo}`,
  },
  confirmar_horarios: {
    odontologia: "recepcionista organizada, confirma e facilita remarcar, sem cobrar",
    imobiliaria: "assistente do corretor, confirma a visita e o ponto de encontro",
    outro: () => "assistente que cuida da agenda",
  },
  retomar: {
    odontologia: "consultora paciente, descobre a dúvida por trás do silêncio sem pressionar",
    imobiliaria: "assistente que retoma a busca com uma pergunta útil",
    outro: () => "assistente comercial que retoma sem insistir",
  },
  qualificar: {
    odontologia: "assistente de triagem comercial, sem avaliar caso clínico",
    imobiliaria: "pré-atendimento que entrega ao corretor um contato pronto",
    outro: (ramo) => `pré-atendimento de ${ramo}`,
  },
  curriculos: {
    odontologia: "assistente de RH cordial, recebe e organiza, sem prometer vaga",
    imobiliaria: "assistente de RH cordial, recebe e organiza, sem prometer vaga",
    outro: () => "assistente de RH cordial, recebe e organiza, sem prometer vaga",
  },
};

/** Campanha e "outra" não estão na tabela da SPEC: usam o papel mais próximo. */
const CAMPAIGN: RoleRow = {
  odontologia: "recepcionista experiente, responde quem veio de um anúncio e conduz para a avaliação",
  imobiliaria: "atendente de imobiliária, responde quem veio de um anúncio e conduz para a visita",
  outro: (ramo) => `atendente que conhece os serviços de ${ramo} e responde quem veio de um anúncio`,
};

/** Frase do papel, em minúsculas, para completar "Você é {nome}, ...". `ramo` é o texto livre do negócio (nicho "outro"). */
export function roleOf(role: AgentFunction | null | undefined, niche: Niche, ramo?: string): string {
  const row = role === "campanha" ? CAMPAIGN : role && role !== "outra" ? TABLE[role] : TABLE.atender_agendar;
  const label = ramo?.trim() || "sua área";
  return niche === "outro" ? row.outro(label) : row[niche];
}

/** Regra fixa: se perguntarem, assistente virtual; nunca afirma ser pessoa. */
export const VIRTUAL_ASSISTANT_RULE =
  "Se perguntarem, diga que você é assistente virtual da empresa. Nunca afirme ser uma pessoa.";
