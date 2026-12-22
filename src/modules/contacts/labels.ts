/** Como a clínica chama a base de contatos. Só o nicho sai do perfil interno, e só no servidor. */
import { vocabularyOf, type Vocabulary } from "@/lib/vocabulary";

export const contactsLabel = (niche: string | null | undefined) => vocabularyOf(niche).contacts;

/** Rótulos escritos para clínica ("Paciente ativo", "Ex-paciente") no vocabulário da conta. */
export const inVocabulary = (label: string, v: Vocabulary) =>
  label.replace("Pacientes", v.People).replace("Paciente", v.People.slice(0, -1)).replace("paciente", v.person);
