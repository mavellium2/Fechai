import { describe, expect, it } from "vitest";
import { clinicLines, nextClinicQuestion, personalSchema, needsPersonal, signupJob, tomorrow, validChoices } from "@/modules/signup/progressive-profile";

const clinic = {
  businessSegment: "odontologia", clinicSurvey: null,
  signupAnswers: { treatments: ["implante"], dentists: "2_3", attendants: "1", whatsappOwner: "recepcao", patientSources: ["google"] },
  profile: { niche: null, specialties: [], professionalCount: null, attendantCount: null,
    context: { ticket: "100000", followUpOwner: "Recepção", budgetFollowUp: "sempre" } },
};
describe("Perfil individual e perguntas progressivas", () => {
  it("permite omitir a idade e rejeita opções fora do catálogo", () => {
    const profile = { job: "dentista", tenure: "1 a 3 anos" };
    expect(needsPersonal(profile, 0)).toBe(false);
    expect(personalSchema.safeParse({ ...profile, age: "1980" }).success).toBe(false);
    expect(personalSchema.safeParse({ ...profile, job: "SUPERADMIN" }).success).toBe(false);
  });
  it("adia a pergunta por 24 horas", () => {
    expect(needsPersonal({ nextAt: tomorrow(0) }, 1)).toBe(false);
    expect(needsPersonal({ nextAt: tomorrow(0) }, 86400000)).toBe(true);
    expect(nextClinicQuestion({ ...clinic, clinicSurvey: { nextAt: tomorrow(0) } }, 0)).toBeNull();
  });
  it("reaproveita o cadastro, o perfil interno e a condição do software", () => {
    expect(nextClinicQuestion(clinic, 0)?.key).toBe("agenda");
    const withAgenda = (value: string) => ({ ...clinic, clinicSurvey: { answers: { agenda: [value] } } });
    expect(nextClinicQuestion(withAgenda("papel"), 0)).toBeNull();
    expect(nextClinicQuestion(withAgenda("software"), 0)?.key).toBe("agendaSoftware");
    expect(nextClinicQuestion({ ...clinic, businessSegment: "imobiliaria" }, 0)).toBeNull();
  });
  it("valida opções múltiplas e consolida os rótulos do painel", () => {
    const q = nextClinicQuestion({ ...clinic, signupAnswers: { ...clinic.signupAnswers, treatments: [] } }, 0)!;
    expect(q.key).toBe("specialties");
    expect(validChoices(q, ["implante", "ortodontia"])).toBe(true);
    expect(validChoices(q, ["implante", "implante"])).toBe(false);
    expect(validChoices(q, ["inválida"])).toBe(false);
    expect(clinicLines({ answers: { specialties: ["implante", "ortodontia"] } })[0][1]).toBe("Implante, Ortodontia");
  });
});

describe("função já respondida no cadastro", () => {
  it("não pergunta de novo a quem disse que é dono", () => {
    expect(signupJob("dono_dentista")).toBe("dono");
    expect(signupJob("gerente")).toBe("gerente");
    expect(signupJob("outro")).toBe("outro");
    expect(signupJob("cargo_inventado")).toBeNull();
    expect(signupJob(null)).toBeNull();
  });
});
