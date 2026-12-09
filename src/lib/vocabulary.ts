/**
 * Como o painel chama as pessoas atendidas e o negócio, conforme o nicho.
 * As três palavras de negócio são femininas, e "paciente"/"cliente" dividem os
 * artigos: trocar a palavra não muda o resto da frase. Importável no cliente.
 */
export type Vocabulary = {
  person: "paciente" | "cliente";
  people: "pacientes" | "clientes";
  People: "Pacientes" | "Clientes";
  business: "clínica" | "imobiliária" | "empresa";
  /** Nome da base de contatos no menu e na tela. */
  contacts: "Pacientes" | "Clientes" | "Contatos";
};

const CLIENT = { person: "cliente", people: "clientes", People: "Clientes", contacts: "Clientes" } as const;
const PATIENT = { person: "paciente", people: "pacientes", People: "Pacientes" } as const;

/** Conta antiga sem nicho: os textos de antes. */
export const DEFAULT_VOCABULARY: Vocabulary = { ...PATIENT, business: "clínica", contacts: "Contatos" };

export function vocabularyOf(niche: string | null | undefined): Vocabulary {
  if (niche === "odontologia") return { ...PATIENT, business: "clínica", contacts: "Pacientes" };
  if (niche === "imobiliaria") return { ...CLIENT, business: "imobiliária" };
  return niche ? { ...CLIENT, business: "empresa" } : DEFAULT_VOCABULARY;
}
