import { describe, expect, it } from "vitest";
import { parseContext } from "@/modules/client-profile/context";
import { insightSchema, insightFields } from "@/modules/client-profile/insights";
import { signupProfile, signupSuppliers } from "@/modules/signup/profile";
import { answerLines } from "@/modules/signup/questions";

const clinic = {
  dentists: "2_3", attendants: "1", whatsappOwner: "dentista_dono", agenda: "software", agendaSoftware: "outro", agendaSoftwareOther: "iClinic",
  patientSources: ["google", "indicacao"], serviceModel: "misto", treatments: ["implante"], pains: ["faltas", "lead_nao_agenda"],
};
const input = { segment: "odontologia", businessName: "Clínica Aurora", referralSource: "instagram", answers: clinic };

describe("o cadastro preenche a ficha", () => {
  it("clínica: não transforma faixa em número", () => {
    const profile = signupProfile(input);
    expect(profile).toMatchObject({ tradeName: "Clínica Aurora", professionalCount: null, attendantCount: 1, serviceModel: "misto" });
    expect(profile.context).toEqual({ attendants: "dono", difficulties: "Pacientes faltam, Lead não agenda", origin: "inbound" });
    expect(signupSuppliers("odontologia", clinic)).toEqual([{ service: "sistema", companyName: "iClinic" }]);
    expect(signupSuppliers("odontologia", { agenda: "papel" })).toEqual([{ service: "sistema", companyName: null }]);
  });

  it("imobiliária: CRM vira o software de atendimento", () => {
    const answers = { brokers: "so_eu", dealTypes: "ambos", whatsappOwner: "corretor_proprio", leadStore: "crm", crm: "jetimob" };
    const profile = signupProfile({ ...input, segment: "imobiliaria", answers });
    expect(profile).toMatchObject({ professionalCount: 1, specialties: ["venda", "locacao"] });
    expect(profile.context).toMatchObject({ attendants: "comercial", relationshipControl: "crm" });
    expect(signupSuppliers("imobiliaria", answers)).toEqual([{ service: "atendimento", companyName: "Jetimob" }]);
  });

  it("o que vai para o contexto é aceito pela ficha", () => {
    const { context } = signupProfile({ ...input, segment: "imobiliaria", answers: { whatsappOwner: "central", leadStore: "whatsapp" } });
    expect(parseContext(context)).toEqual(context);
    const form = Object.fromEntries(insightFields("service").map((field) => [field.key, context[field.key] ?? ""]));
    expect(insightSchema("service").safeParse(form).success).toBe(true);
  });

  it("mostra todas as respostas em texto", () => {
    expect(answerLines("odontologia", clinic)).toContainEqual(["Quantos dentistas?", "2 a 3"]);
    expect(answerLines("odontologia", clinic)).toContainEqual(["Qual software?", "iClinic"]);
  });
});

describe("vocabulário por nicho", () => {
  it("clínica vê pacientes; imobiliária e outros veem clientes", async () => {
    const { vocabularyOf } = await import("@/lib/vocabulary");
    const { inVocabulary } = await import("@/modules/contacts/labels");
    expect(vocabularyOf("odontologia").contacts).toBe("Pacientes");
    expect(vocabularyOf("imobiliaria")).toMatchObject({ contacts: "Clientes", business: "imobiliária" });
    expect(vocabularyOf("outro")).toMatchObject({ contacts: "Clientes", business: "empresa" });
    expect(inVocabulary("Pacientes ativos", vocabularyOf("outro"))).toBe("Clientes ativos");
    expect(inVocabulary("Ex-paciente", vocabularyOf("imobiliaria"))).toBe("Ex-cliente");
    expect(inVocabulary("Paciente inativo", vocabularyOf("odontologia"))).toBe("Paciente inativo");
  });
});
