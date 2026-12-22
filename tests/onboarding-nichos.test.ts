import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { AiError } from "@/modules/ai/types";
import { fieldsFor, missingFields, nicheOf, type ProfileView } from "@/modules/agent-profile/fields";
import { personaFromProfile, summarize, wantedActions } from "@/modules/onboarding-chat/agent-config";
import { needQuestion, outOfScriptMessage, quickAnswer, usesClinicorp } from "@/modules/onboarding-chat/discovery";
import { systemPrompt } from "@/modules/onboarding-chat/prompt";
import { welcome, welcomeOptions } from "@/modules/onboarding-chat/session";
import { SCANNED_PDF, tooBigMessage, unreadablePdfMessage } from "@/modules/onboarding-chat/source-files";
import { readFailureMessage } from "@/modules/onboarding-chat/source-service";
import { onboardingTools } from "@/modules/onboarding-chat/tools";

const keys = (niche: Parameters<typeof fieldsFor>[0]) => fieldsFor(niche).map((f) => f.key);
/** Só o que a pessoa lê: rótulo, pergunta e botões (os `value` internos não aparecem). */
const shown = (niche: Parameters<typeof fieldsFor>[0]) =>
  fieldsFor(niche).flatMap((f) => [f.label, f.question, ...(f.options ?? []).map((o) => o.label)]).join(" | ");
const view = (niche: ProfileView["niche"], values: ProfileView["values"] = {}, unconfirmed: string[] = []): ProfileView => ({ niche, values, unconfirmed, progress: 0 });

describe("roteiro por nicho", () => {
  it("segmento desconhecido, antigo ou vazio cai em 'outro'", () => {
    expect(nicheOf("odontologia")).toBe("odontologia");
    expect(nicheOf("imobiliaria")).toBe("imobiliaria");
    expect(nicheOf("advocacia")).toBe("outro");
    expect(nicheOf(null)).toBe("outro");
  });

  it("clínica mantém o roteiro de sempre", () => {
    expect(keys("odontologia")).toEqual([
      "tasks", "separations", "address", "businessHours", "services", "attendance", "insurances", "treatments",
      "evaluation", "evaluationPriceCents", "urgency", "dentists", "payment", "agentName", "tone", "canQuotePrice", "goal", "handoffRules",
    ]);
  });

  it("imobiliária pergunta operação, imóveis, regiões, qualificação e visitas, sem nada de clínica", () => {
    const list = keys("imobiliaria");
    for (const key of ["operation", "propertyTypes", "regions", "leadQualification", "visits"] as const) expect(list).toContain(key);
    for (const key of ["attendance", "treatments", "evaluation", "urgency", "dentists", "businessType"] as const) expect(list).not.toContain(key);
    expect(shown("imobiliaria")).not.toMatch(/clínica|paciente|consulta/i);
  });

  it("'outro' começa descobrindo o que a empresa faz", () => {
    expect(keys("outro")[0]).toBe("businessType");
    expect(missingFields({}, [], "outro")[0]!.key).toBe("businessType");
    expect(shown("outro")).not.toMatch(/clínica|paciente|consulta/i);
  });
});

describe("conversa fora da clínica", () => {
  it("boas-vindas de 'outro' pergunta o negócio e aproveita o que foi escrito no cadastro", () => {
    const text = welcome("Ana Souza", "Demora pra responder", "outro", "Escola de idiomas");
    expect(text).toContain("Oi, Ana!");
    expect(text).toContain("“Escola de idiomas”");
    expect(text).toContain("quem são os seus clientes");
    expect(text).not.toMatch(/clínica|paciente/);
    expect(welcomeOptions("Demora pra responder", "outro")).toBeNull();
  });

  it("imobiliária abre pela dor, falando de clientes", () => {
    const text = welcome("Bruno", "Lead de portal ruim", "imobiliaria");
    expect(text).toContain("clientes da sua imobiliária");
    expect(welcomeOptions("Lead de portal ruim", "imobiliaria")?.items).toHaveLength(3);
  });

  it("depois do negócio, a necessidade vem com os botões da dor", () => {
    expect(needQuestion("Demora pra responder").options?.items).toHaveLength(3);
    expect(needQuestion(undefined).options).toBeNull();
  });

  it("dor da imobiliária vira tarefa com clique, sem IA", () => {
    expect(quickAnswer("Resolver essa dor", null, { pains: ["falta_visita"] }, view("imobiliaria"))).toEqual({
      save: { field: "tasks", value: ["confirmar_consulta"] },
    });
  });

  it("Clinicorp só aparece para clínica", () => {
    expect(usesClinicorp({}, "outro")).toBe(false);
    expect(onboardingTools("imobiliaria").map((t) => t.name)).not.toContain("oferecer_clinicorp");
    expect(onboardingTools("odontologia").map((t) => t.name)).toContain("oferecer_clinicorp");
    const fieldEnum = (niche: "outro") =>
      ((onboardingTools(niche).find((t) => t.name === "definir_campo")!.parameters as { properties: { campo: { enum: string[] } } }).properties.campo.enum);
    expect(fieldEnum("outro")).toContain("businessType");
    expect(fieldEnum("outro")).not.toContain("treatments");
  });

  it("instruções da IA de 'outro' mandam descobrir o segmento e não citam clínica", () => {
    const prompt = systemPrompt({ businessName: "Aurora", userName: "Ana", pains: null, agentLimit: 1, profile: view("outro") });
    expect(prompt).toContain("businessType");
    expect(prompt).toContain("a empresa \"Aurora\"");
    expect(prompt).not.toMatch(/clínica|paciente|Clinicorp/);
  });

  it("fora do roteiro fala do público certo", () => {
    expect(outOfScriptMessage("falar com fornecedores", "imobiliaria").content).toContain("clientes da imobiliária");
  });
});

describe("agente fora da clínica", () => {
  const base = { agentName: "Lia", tone: "proximo", canQuotePrice: "nao", goal: "qualificar", handoffRules: ["pedido_humano"] };

  it("imobiliária: ramo, regiões, qualificação e visita com corretor, sem limite de clínica", () => {
    const values = {
      ...base,
      operation: "ambos",
      propertyTypes: ["residencial", "alto_padrao"],
      regions: ["Centro", "Jardim América"],
      leadQualification: ["faixa_preco", "financiamento"],
      visits: "corretor",
    };
    const persona = personaFromProfile(values, [], "Aurora Imóveis", wantedActions(values), "imobiliaria");
    expect(persona.sector).toBe("imobiliária");
    expect(persona.offer).toContain("Informações da imobiliária:");
    expect(persona.offer).toContain("Venda e locação");
    expect(persona.offer).toContain("Centro; Jardim América");
    expect(persona.avoid).toContain("faixa de preço, se vai financiar");
    expect(persona.avoid).toContain("passe a conversa para um corretor");
    expect(persona.avoid).toContain("pela equipe");
    expect(persona.avoid).not.toContain("diagnóstico");
    expect(wantedActions(values)).toContain("handoff_human");
    expect(wantedActions({ ...values, visits: "agenda" })).toContain("schedule_meeting");
  });

  it("'outro': o ramo é o que a empresa contou", () => {
    const values = { ...base, businessType: "Escola de idiomas para adultos" };
    const persona = personaFromProfile(values, [], "Aurora", [], "outro");
    expect(persona.sector).toBe("Escola de idiomas para adultos");
    expect(persona.avoid).toContain("Você não marca horários");
    const summary = summarize({ niche: "outro", values, unconfirmed: [], missing: [], knowledgeCount: 0, actionLimit: 2, clinicorp: false });
    expect(summary.items.map((i) => i.label)).not.toContain("Limite fixo");
    expect(summary.notices[0]).toContain("aos clientes");
  });
});

describe("mensagens de erro do material", () => {
  const withCause = (name: string) => {
    const cause = new Error("x");
    cause.name = name;
    return new Error("Não consegui ler este PDF.", { cause });
  };

  it("diz por que o PDF não abriu", () => {
    expect(unreadablePdfMessage(withCause("PasswordException"))).toContain("protegido por senha");
    expect(unreadablePdfMessage(withCause("InvalidPDFException"))).toContain("corrompido ou incompleto");
    expect(unreadablePdfMessage(withCause("FormatError"))).toContain("corrompido ou incompleto");
    expect(unreadablePdfMessage(new Error("?"))).toContain("formato que o leitor não reconhece");
    expect(SCANNED_PDF).toContain("escaneada");
    expect(tooBigMessage(12.5 * 1024 * 1024)).toContain("12,5 MB");
  });

  it("falha que não é do arquivo diz isso e o que fazer", () => {
    const ai = (code: "rate_limit" | "quota_exceeded" | "auth" | "provider") => new AiError(code, "x", { provider: "openai", model: "m" });
    expect(readFailureMessage(ai("provider"))).toContain("sobrecarregada");
    expect(readFailureMessage(ai("quota_exceeded"))).toContain("limite de uso");
    expect(readFailureMessage(ai("auth"))).toContain("do nosso lado");
    const timeout = new Error("The operation was aborted due to timeout");
    timeout.name = "TimeoutError";
    expect(readFailureMessage(timeout)).toContain("tempo limite");
    expect(readFailureMessage(new Error("boom"))).toContain("O seu arquivo não tem problema");
    for (const message of [readFailureMessage(new Error("boom")), unreadablePdfMessage(new Error("?"))]) {
      expect(message).not.toMatch(/Error|Exception|\b\d{3}\b/);
    }
  });
});
