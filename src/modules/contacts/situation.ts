/** Quem é esta pessoa para a clínica, calculado das oportunidades e da última interação. */
export type ContactSituation = "lead" | "patient_active" | "patient_inactive" | "ex_patient";

export const SITUATION_LABELS: Record<ContactSituation, string> = {
  lead: "Lead", patient_active: "Paciente ativo", patient_inactive: "Paciente inativo", ex_patient: "Ex-paciente",
};

/** Sem interação por este prazo, o paciente passa a inativo. Ainda não é configurável. */
export const INACTIVE_AFTER_DAYS = 365;

type Opportunity = { funnel: string; outcome: "open" | "won" | "lost" };

/**
 * Paciente é quem fechou a primeira avaliação ou entrou em tratamento.
 * Ex-paciente concluiu o tratamento e não tem outro em andamento. Tratamento
 * pausado, ou silêncio longo, deixa o paciente inativo.
 */
export function contactSituation(opportunities: Opportunity[], lastActivityAt: Date, now: Date, knownPatient = false): ContactSituation {
  const treatments = opportunities.filter(({ funnel }) => funnel === "treatment");
  const patient = knownPatient || treatments.length > 0 || opportunities.some(({ funnel, outcome }) => funnel === "first_visit" && outcome === "won");
  if (!patient) return "lead";
  const inTreatment = treatments.some(({ outcome }) => outcome === "open");
  if (!inTreatment && treatments.some(({ outcome }) => outcome === "won")) return "ex_patient";
  if (!inTreatment && treatments.some(({ outcome }) => outcome === "lost")) return "patient_inactive";
  return now.getTime() - lastActivityAt.getTime() > INACTIVE_AFTER_DAYS * 86_400_000 ? "patient_inactive" : "patient_active";
}
