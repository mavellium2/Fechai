import { parseRelationship, relationshipSchema, relationshipText, socialHandle } from "@/modules/client-profile/relationship";
import { durationLabel, initialsOf, nextAnniversary, upcomingDates } from "@/modules/client-profile/profile-view";
import { describe, expect, it } from "vitest";
import { parseCompany } from "@/lib/br-company";
import { completeness } from "@/modules/client-profile/completeness";
import { BRAND_FIELDS, PARTNER_FIELDS } from "@/modules/client-profile/context";
import { ALL_INSIGHT_FIELDS, insightFields, insightSchema } from "@/modules/client-profile/insights";
import { isPastDate } from "@/lib/calendar-date";
import { mergePeople, orderContacts, samePersonName, splitPartners } from "@/modules/client-profile/people";
import { displayName, roleKey } from "@/modules/client-profile/roles";
import { businessSchema, describeValue, diffFields, identificationSchema } from "@/modules/client-profile/fields";

const identification = {
  tradeName: "Instituto do Sorriso", legalName: "", cnpj: "", foundedOn: "", zipCode: "", street: "", addressNumber: "", complement: "", neighborhood: "", city: "Garça", state: "SP",
};
const business = {
  niche: "odontologia", nicheOther: "sobra", specialties: ["ortodontia", "implante", "venda"], serviceModel: "misto",
  unitCount: "1", professionalCount: "", attendantCount: "2", openingHours: {},
};

describe("perfil do cliente", () => {
  it("exige os obrigatórios e guarda vazio como nulo", () => {
    expect(identificationSchema.safeParse({ ...identification, tradeName: " " }).success).toBe(false);
    expect(identificationSchema.safeParse({ ...identification, cnpj: "11.111.111/1111-11" }).success).toBe(false);
    expect(identificationSchema.parse(identification)).toMatchObject({ legalName: null, cnpj: null });
  });

  it("guarda o CEP só com dígitos e recusa incompleto", () => {
    expect(identificationSchema.parse({ ...identification, zipCode: "17400-000" }).zipCode).toBe("17400000");
    expect(identificationSchema.safeParse({ ...identification, zipCode: "174" }).success).toBe(false);
  });

  it("descarta o que o nicho não usa", () => {
    const parsed = businessSchema.parse(business);
    expect(parsed).toMatchObject({ specialties: ["implante", "ortodontia"], nicheOther: null, professionalCount: null, unitCount: 1, openingHours: null });
    expect(businessSchema.parse({ ...business, niche: "imobiliaria" })).toMatchObject({ serviceModel: null, specialties: ["venda"] });
  });

  it("recusa dia aberto sem fechamento depois da abertura", () => {
    const hours = { mon: { closed: false, open: "18:00", close: "08:00" } };
    expect(businessSchema.safeParse({ ...business, openingHours: hours }).success).toBe(false);
  });

  it("registra só o que mudou, sem depender da ordem das chaves", () => {
    const before = { city: "Garça", legalName: null, specialties: [], openingHours: { mon: { open: "08:00", close: "18:00", closed: false } } };
    const after = { city: "Marília", legalName: null, specialties: [], openingHours: { mon: { closed: false, open: "08:00", close: "18:00" } } };
    expect(diffFields(before, after)).toEqual([{ field: "city", oldValue: "Garça", newValue: "Marília" }]);
  });

  it("escreve o histórico em texto", () => {
    expect(describeValue("specialties", ["implante"], "odontologia")).toBe("Implante");
    expect(describeValue("openingHours", { sun: { closed: true, open: null, close: null } })).toBe("Domingo fechado");
    expect(describeValue("cnpj", null)).toBe("vazio");
  });

  it("junta login e cadastro da mesma pessoa e põe o contato principal primeiro", () => {
    const login = { id: "u1", name: "Carla", email: "carla@x.com", phone: null, teamRole: "AGENT", active: true };
    const row = { userId: null, phone: null, jobRoleIds: [] as string[], sex: null, birthDate: null, buyingRole: null, contactRank: null as number | null };
    const people = mergePeople([login], [
      { ...row, id: "p1", name: "Carla S.", email: "CARLA@x.com", jobRoleIds: ["recepcao"] },
      { ...row, id: "p2", name: "Paulo", email: null, contactRank: 1 },
    ]);
    expect(people.map((person) => [person.name, person.id, person.access])).toEqual([["Paulo", "p2", null], ["Carla", "p1", "Atendente"]]);
    expect(people[1]!.jobRoleIds).toEqual(["recepcao"]);
  });

  it("põe no nome o prefixo da primeira função que tem um, sem repetir", () => {
    const roles = [{ id: "dono", name: "Dono", prefix: null, prefixFeminine: null }, { id: "dr", name: "Doutor(a)", prefix: "Dr.", prefixFeminine: "Dra." }];
    expect(displayName({ name: "Calebe", jobRoleIds: ["dono", "dr"], sex: "masculino" }, roles)).toBe("Dr. Calebe");
    expect(displayName({ name: "dr. Ana", jobRoleIds: ["dr"], sex: "feminino" }, roles)).toBe("Dra. Ana");
    expect(displayName({ name: "Calebe", jobRoleIds: ["dono"], sex: "masculino" }, roles)).toBe("Calebe");
    expect(displayName({ name: "Calebe", jobRoleIds: ["dr"], sex: null }, roles)).toBe("Calebe");
    expect(roleKey("  Recepção ")).toBe("recepcao");
  });

  it("aceita só data de calendário válida e passada", () => {
    expect(isPastDate("1980-03-12")).toBe(true);
    expect(isPastDate("1980-02-30")).toBe(false);
    expect(isPastDate("2999-01-01")).toBe(false);
  });

  it("lê o cadastro público do CNPJ", () => {
    expect(parseCompany({ razao_social: "CLINICA X LTDA", data_inicio_atividade: "2010-05-01", cep: "17400-000", logradouro: "DAS FLORES", descricao_tipo_de_logradouro: "RUA", qsa: [{ nome_socio: "ANA" }] }))
      .toMatchObject({ foundedOn: "2010-05-01", zipCode: "17400000", street: "RUA DAS FLORES", partners: ["ANA"] });
    expect(parseCompany({ message: "CNPJ não encontrado" })).toBeNull();
  });

  it("traz os CNAEs e os dados da Receita, com o principal primeiro", () => {
    const company = parseCompany({ razao_social: "X", cnae_fiscal: 8630504, cnae_fiscal_descricao: "Atividade odontológica", cnaes_secundarios: [{ codigo: 600001, descricao: "Outra" }, { codigo: 0, descricao: "" }], capital_social: 1000.5, porte: "DEMAIS", opcao_pelo_simples: null })!;
    expect(company.cnaes).toEqual([{ code: "8630504", description: "Atividade odontológica" }, { code: "0600001", description: "Outra" }]);
    expect(company.companyData).toEqual({ size: "DEMAIS", legalNature: "", shareCapital: 100050, simples: null });
    expect(identificationSchema.parse({ ...identification, cnaes: [] }).cnaes).toBeNull();
    expect(identificationSchema.safeParse({ ...identification, cnaes: [{ code: "86", description: "" }] }).success).toBe(false);
    expect(describeValue("cnaes", company.cnaes.slice(0, 1))).toBe("8630-5/04 Atividade odontológica");
  });

  it("valida os campos do negócio e não deixa “nenhum” junto de outra escolha", () => {
    const empty = (section: "service" | "baseline") => Object.fromEntries(insightFields(section).map((field) => [field.key, ""]));
    expect(insightSchema("service").parse({ ...empty("service"), campaigns: "nenhum,reativacao" }).campaigns).toBe("reativacao");
    expect(insightSchema("service").safeParse({ ...empty("service"), channels: "fax" }).success).toBe(false);
    expect(insightSchema("baseline").parse({ ...empty("baseline"), noShowRate: "12.5" }).noShowRate).toBe("12,5");
    expect(insightSchema("baseline").safeParse({ ...empty("baseline"), noShowRate: "120" }).success).toBe(false);
  });

  it("não repete chave entre os campos guardados juntos", () => {
    const keys = [...PARTNER_FIELDS, ...BRAND_FIELDS, ...ALL_INSIGHT_FIELDS.map((field) => field.key)];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("não cadastra de novo o sócio que já está na equipe", () => {
    expect(samePersonName("Dr. Calebe Junior", "CALEBE SOUZA JUNIOR")).toBe(true);
    expect(samePersonName("Ana", "Ana Paula Lima")).toBe(false);
    expect(samePersonName("Paulo Junior", "Calebe Junior")).toBe(false);
    expect(splitPartners(["JOSÉ DA SILVA", "MARIA DE SOUZA", "MARIA DE SOUZA"], ["Jose Silva"])).toEqual({ add: ["Maria de Souza"], found: ["José da Silva", "Maria de Souza"] });
  });
});

describe("tela Perfil do cliente", () => {
  it("conta o tempo em anos ou meses completos", () => {
    expect(durationLabel("2014-12-06", "2026-12-05")).toBe("11 anos");
    expect(durationLabel("2026-07-01", "2026-12-05")).toBe("5 meses");
    expect(durationLabel("2026-12-01", "2026-12-05")).toBe("< 1 mês");
  });

  it("acha o próximo aniversário, inclusive na virada do ano e em 29/02", () => {
    expect(nextAnniversary("1990-12-05", "2026-12-05")).toEqual({ date: "2026-12-05", inDays: 0, years: 36 });
    expect(nextAnniversary("1990-01-02", "2026-12-05")).toEqual({ date: "2027-01-02", inDays: 28, years: 37 });
    expect(nextAnniversary("2000-02-29", "2027-02-01").date).toBe("2027-03-01");
    expect(upcomingDates([{ name: "Ana", birthDate: "1990-12-20" }, { name: "Bia", birthDate: "1990-06-01" }], "2020-12-10", "2026-12-05").map((item) => item.name))
      .toEqual(["Aniversário da empresa", "Ana"]);
  });

  it("monta as iniciais sem o prefixo", () => {
    expect(initialsOf("Dr. Calebe Souza Junior")).toBe("CJ");
    expect(initialsOf("Instituto")).toBe("I");
  });
});

describe("contatos principais em ordem", () => {
  const luana = { name: "Luana", contactRank: 1 as number | null };
  const calebe = { name: "Calebe", contactRank: 2 as number | null };
  const names = (list: { name: string }[]) => list.map((item) => item.name);

  it("coloca na posição pedida e empurra os demais", () => {
    const ana = { name: "Ana", contactRank: null as number | null };
    expect(names(orderContacts([calebe, luana], ana, 1))).toEqual(["Ana", "Luana", "Calebe"]);
    expect(names(orderContacts([luana], calebe, 9))).toEqual(["Luana", "Calebe"]);
  });

  it("tira da lista sem deixar buraco", () => {
    expect(names(orderContacts([calebe], luana, null))).toEqual(["Calebe"]);
  });
});

describe("relacionamento com a pessoa", () => {
  const empty = {
    channel: "", bestTime: "", style: "", sentiment: "", values: "", decides: "", notes: "", joinedOn: "", clinicDays: [], specialty: "",
    training: "", usage: "", instagram: "", linkedin: "", interests: "", lastContactOn: "", lastContactSubject: "",
  };

  it("guarda só o que foi preenchido, com os dias na ordem da semana", () => {
    const data = relationshipSchema.parse({ ...empty, channel: "whatsapp", clinicDays: ["fri", "mon"] });
    expect(parseRelationship(data)).toEqual({ channel: "whatsapp", clinicDays: ["mon", "fri"] });
    expect(relationshipText("clinicDays", data.clinicDays)).toBe("Segunda, Sexta");
  });

  it("fica só com o usuário da rede social e recusa outro endereço", () => {
    expect(socialHandle("https://www.instagram.com/dra.luana/?hl=pt")).toBe("dra.luana");
    expect(socialHandle("@calebe")).toBe("calebe");
    expect(relationshipSchema.safeParse({ ...empty, instagram: "javascript:alert(1)" }).success).toBe(false);
    expect(relationshipSchema.safeParse({ ...empty, linkedin: "https://exemplo.com/x" }).success).toBe(false);
    expect(relationshipSchema.safeParse({ ...empty, sentiment: "bravo" }).success).toBe(false);
  });
});

describe("perfil preenchido", () => {
  const empty = { address: {}, profile: null, hasPeople: false, hasMainContact: false, hasLogo: false };

  it("começa em zero e só conta o que se aplica", () => {
    const start = completeness(empty);
    expect(start.percent).toBe(0);
    const structure = (profile: Record<string, unknown>) => completeness({ ...empty, profile }).sections.find((item) => item.param === "negocio")!;
    expect(structure({ niche: "odontologia" }).total).toBe(structure({ niche: "imobiliaria" }).total + 1);
    expect(structure({ niche: "outro" }).missing).toContain("Qual nicho");
    expect(start.sections.flatMap((item) => item.missing)).not.toContain("Complemento");
  });

  it("só chega a 100% com tudo preenchido", () => {
    const context = Object.fromEntries([...PARTNER_FIELDS, ...ALL_INSIGHT_FIELDS.map((field) => field.key)].map((key) => [key, "x"]));
    const filled = {
      address: { zipCode: "1", street: "x", addressNumber: "1", neighborhood: "x", city: "x", state: "SP" },
      profile: { tradeName: "x", legalName: "x", cnpj: "1", foundedOn: "x", cnaes: [1], niche: "imobiliaria", specialties: ["venda"], unitCount: 0, professionalCount: 1, attendantCount: 1, openingHours: {}, context, mavelliumOwnerId: "u" },
      hasPeople: true, hasMainContact: true, hasLogo: true, services: ["marketing", "trafego", "sistema", "atendimento"],
    };
    expect(completeness(filled)).toMatchObject({ percent: 100, missing: 0 });
    expect(completeness({ ...filled, hasLogo: false }).percent).toBe(98);
  });
});
