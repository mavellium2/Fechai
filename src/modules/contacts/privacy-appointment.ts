/** Um agendamento vinculado pode ser de outra pessoa atendida pelo contato. */
export const privacyPatientNameKey = (name: string | null) =>
  name?.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR") || null;
