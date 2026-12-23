import { describe, expect, it } from "vitest";
import {
  activeSpecialties,
  addressOf,
  hoursFromAppointments,
  professionalNames,
  specialtiesOf,
  treatmentsOf,
} from "@/modules/scheduling/clinicorp-profile";
import { fieldByKey } from "@/modules/agent-profile/fields";
import { askConfirm, planMessage, quickAnswer, usesClinicorp } from "@/modules/onboarding-chat/discovery";
import { CONNECT_OPTIONS, SKIP_CONNECT } from "@/modules/onboarding-chat/tools";

// 2026-12-07 é segunda-feira.
const appointment = (fromTime: string, toTime: string, extra: object = {}) => ({ date: "2026-12-07T00:00:00Z", fromTime, toTime, ...extra });

describe("leitura do Clinicorp", () => {
  it("deduz o horário das consultas e ignora canceladas e dias com pouco movimento", () => {
    const hours = hoursFromAppointments([
      appointment("08:10", "09:00"),
      appointment("10:00", "11:00"),
      appointment("17:00", "17:45"),
      appointment("06:00", "22:00", { Canceled: "X" }),
      appointment("06:00", "22:00", { ItemType: "BLOCK" }),
      { date: "2026-12-12T00:00:00Z", fromTime: "09:00", toTime: "10:00" },
    ]);
    expect(hours).toEqual({ seg: { open: "08:00", close: "18:00" } });
  });

  it("usa só nomes e especialidades", () => {
    const procedures = [
      { ProcedureExpertiseName: "Implantodontia", PriceListName: "Particular", Type: "PRIVATE" },
      { ProcedureExpertiseName: "Ortodontia", PriceListName: "OdontoPrev", Type: "CONVENIO" },
      { ProcedureExpertiseName: "ortodontia", PriceListName: "OdontoPrev", Type: "CONVENIO" },
    ];
    expect(specialtiesOf(procedures)).toHaveLength(2);
    expect(treatmentsOf(specialtiesOf(procedures))).toEqual(["implante", "ortodontia"]);
    expect(professionalNames([{ name: "Dra. Ana", cpf: "000", email: "a@b.c" }])).toEqual(["Dra. Ana"]);
  });

  it("lê os procedimentos agrupados por tabela, como a API devolve de fato", () => {
    const grouped = {
      "IMPLANTE": [{ ProcedureExpertiseName: "IMPLANTE " }],
      Particular: [{ ProcedureExpertiseName: "Radiologia   " }, { ProcedureExpertiseName: "implante" }],
    };
    expect(specialtiesOf(grouped).map((s) => s.toLowerCase())).toEqual(["implante", "radiologia"]);
    expect(activeSpecialties([{ Description: "Cirurgia", Active: "X" }, { Description: "Antiga", Active: "" }])).toEqual(["Cirurgia"]);
  });

  it("pega o endereço da clínica escolhida", () => {
    const businesses = [{ id: 1, Address: "Rua A" }, { id: 2, Address: { street: "Rua B", number: "10", city: "Bauru" } }];
    expect(addressOf(businesses, "2")).toBe("Rua B, 10, Bauru");
    expect(addressOf(null, null)).toBeNull();
  });
});

describe("Clinicorp na conversa", () => {
  const profile = { niche: "odontologia" as const, values: { tasks: ["agendar"], separations: ["nenhuma"] }, unconfirmed: [], progress: 10 };

  it("oferece a conexão a quem usa Clinicorp ou não disse onde fica a agenda", () => {
    expect(usesClinicorp({ agenda: "software", agendaSoftware: "clinicorp" }, "odontologia")).toBe(true);
    expect(usesClinicorp({}, "odontologia")).toBe(true);
    expect(usesClinicorp({}, "imobiliaria")).toBe(false);
    expect(usesClinicorp({ agenda: "papel" }, "odontologia")).toBe(false);
    expect(planMessage(profile, 1, true)!.options).toEqual(CONNECT_OPTIONS);
  });

  it("'Agora não' segue o roteiro sem IA", () => {
    const quick = quickAnswer(SKIP_CONNECT, CONNECT_OPTIONS, {}, profile);
    expect(quick).toMatchObject({ say: { content: fieldByKey("attendance", "odontologia")!.question } });
  });

  it("confere o que veio do Clinicorp, mesmo em campo sem botões", () => {
    const say = askConfirm(fieldByKey("address", "odontologia")!, "Rua A", true);
    expect(say.content).toContain("No Clinicorp encontrei");
    const values = { niche: "odontologia" as const, values: { address: "Rua A" }, unconfirmed: ["address"], progress: 0 };
    expect(quickAnswer("Sim, é isso", say.options, {}, values)).toEqual({ save: { field: "address", value: "Rua A" } });
    expect(quickAnswer("Mudou", say.options, {}, values)).toMatchObject({ say: { options: null } });
  });
});
