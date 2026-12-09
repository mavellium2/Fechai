import { describe, expect, it } from "vitest";
import { NICHES } from "@/modules/client-profile/niches";
import { SERVICE_MODELS } from "@/modules/client-profile/fields";
import { signupProfile } from "@/modules/signup/profile";
import { checkAnswers, SIGNUP_FLOWS } from "@/modules/signup/questions";

const { company, routine } = SIGNUP_FLOWS.odontologia;
const full = {
  dentists: "so_eu", attendants: "1", whatsappOwner: "recepcao", agenda: "papel",
  patientSources: ["google"], serviceModel: "misto", treatments: ["implante"], pains: ["faltas"],
};

describe("perguntas do cadastro", () => {
  it("aceita o preenchimento completo e cobra o que falta", () => {
    expect(checkAnswers([...company, ...routine], full).errors).toEqual({});
    expect(Object.keys(checkAnswers(company, {}).errors)).toEqual(["dentists", "attendants"]);
  });

  it("maior dor aceita até duas", () => {
    const { errors } = checkAnswers(routine, { ...full, pains: ["faltas", "lead_nao_agenda", "demora_resposta"] });
    expect(errors.pains).toBe("Escolha no máximo 2.");
  });

  it("só pergunta o software quando a agenda está num, e “Outro” pede o nome", () => {
    expect(checkAnswers(routine, full).errors.agendaSoftware).toBeUndefined();
    expect(checkAnswers(routine, { ...full, agenda: "software" }).errors.agendaSoftware).toBeUndefined(); // dá para pular
    const semNome = checkAnswers(routine, { ...full, agenda: "software", agendaSoftware: "outro" });
    expect(semNome.errors.agendaSoftwareOther).toBeDefined();
  });

  it("não grava valor inventado, chave desconhecida nem resposta escondida", () => {
    const { answers, errors } = checkAnswers(routine, { ...full, whatsappOwner: "hacker", agendaSoftware: "clinicorp", qualquer: "x" });
    expect(errors.whatsappOwner).toBeDefined();
    expect(answers).not.toHaveProperty("agendaSoftware");
    expect(answers).not.toHaveProperty("qualquer");
  });

  it("os valores que vão para a ficha existem nela", () => {
    for (const segment of ["odontologia", "imobiliaria"] as const) {
      const key = segment === "odontologia" ? "treatments" : "dealTypes";
      const question = [...SIGNUP_FLOWS[segment].company, ...SIGNUP_FLOWS[segment].routine].find((item) => item.key === key)!;
      for (const { value } of question.options) {
        for (const specialty of signupProfile({ segment, businessName: "x", referralSource: "google", answers: { [key]: value } }).specialties) {
          expect(NICHES[segment].specialties.map((item) => item.value)).toContain(specialty);
        }
      }
    }
    const model = SIGNUP_FLOWS.odontologia.routine.find((item) => item.key === "serviceModel")!;
    expect(model.options.map((item) => item.value).sort()).toEqual(SERVICE_MODELS.map((item) => item.value).sort());
  });
});
