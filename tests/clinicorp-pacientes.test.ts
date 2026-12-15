import { beforeEach, describe, expect, it, vi } from "vitest";

/** Importação de pacientes do Clinicorp: dados fictícios. */
const db = vi.hoisted(() => {
  const state = { leads: [] as Record<string, unknown>[], records: new Map<string, Record<string, unknown>>() };
  const lead = {
    findMany: async () => state.leads,
    findFirst: async ({ where }: { where: { phone: { in: string[] } } }) => state.leads.find((l) => where.phone.in.includes(l.phone as string)) ?? null,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: `l${state.leads.length + 1}`, nameEditedAt: null, isTest: false, ...data };
      state.leads.push(row);
      return row;
    },
    updateMany: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      Object.assign(state.leads.find((l) => l.id === where.id)!, data);
      return { count: 1 };
    },
  };
  const prisma = {
    lead,
    patient: { upsert: async () => ({}) },
    clinicorpRecord: {
      findMany: async () => [...state.records.values()],
      upsert: async ({ create }: { create: { kind: string; externalId: string } & Record<string, unknown> }) =>
        state.records.set(`${create.kind}:${create.externalId}`, create),
    },
  };
  return { state, prisma };
});
vi.mock("@/modules/scheduling/clinicorp-pace", async (real) => ({ ...await real<typeof import("@/modules/scheduling/clinicorp-pace")>(), breathe: async () => {} }));
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/modules/agent-engine/conversation-lock", () => ({
  withConversationContactLock: (_t: string, _p: string, run: (client: unknown) => unknown) => run(db.prisma),
}));

import type { ClinicorpAgendaItem } from "@/modules/scheduling/clinicorp";
import { savePeople } from "@/modules/scheduling/clinicorp-patients";
import { mergePeople, originFrom, patientOf } from "@/modules/scheduling/clinicorp-people";

const now = new Date("2026-12-10T12:00:00Z");
const rules = () => ({ completedStatusTypes: ["PRESENT"], noShowStatusTypes: ["ABSENT"] });
const visit = (id: string, phone: string, day: string, extra: Partial<ClinicorpAgendaItem> = {}) => ({
  id, phone, patientName: "Marcos Exemplo", startsAt: new Date(`${day}T13:00:00Z`), endsAt: null, professional: null, notes: null,
  category: "Avaliação", canceled: false, statusType: null, ...extra,
});
const estimate = {
  id: 77, PatientName: "Marcos Exemplo", PatientMobilePhone: "(11) 98888-7777", Status: "APPROVED",
  ApprovedDate: "2026-11-05T12:00:00Z", Amount: 3500.5, ProcedureList: [{ OperationDescription: "Implante" }],
};

beforeEach(() => {
  db.state.leads = [];
  db.state.records.clear();
});

describe("juntar os caminhos do Clinicorp", () => {
  it("avaliação feita e implante aprovado viram um paciente, com o histórico", () => {
    const [marcos, ...others] = mergePeople({
            registered: [{ Name: "Marcos Exemplo", MobilePhone: "11 8888-7777" }],
      agenda: [visit("1", "11988887777", "2026-11-01", { statusType: "PRESENT" })],
      estimates: [estimate],
    }, now, rules);
    expect(others).toEqual([]);
    expect(marcos).toMatchObject({ name: "Marcos Exemplo", patientAt: new Date("2026-11-01T13:00:00Z"), lastVisitAt: new Date("2026-11-01T13:00:00Z") });
    expect(marcos!.records.map((r) => [r.kind, r.status, r.title, r.valueCents])).toEqual([
      ["consulta", "realizada", "Avaliação", null],
      ["orcamento", "aprovado", "Implante", 350050],
    ]);
  });

  it("consulta passada sem evidência de presença não vira visita", () => {
    const agenda = [null, "CONFIRMED", "OUTRO", "ABSENT"].map((statusType, i) =>
      visit(String(i), "11988887777", "2026-11-01", { statusType }));
    const [person] = mergePeople({ registered: [], agenda, estimates: [] }, now, rules);
    expect(person.records.map(r => r.status)).toEqual(["não verificada", "não verificada", "não verificada", "faltou"]);
    expect(person.patientAt).toBeNull();
    expect(person.lastVisitAt).toBeNull();
  });

  it("quem só marcou, faltou ou cancelou ainda não é paciente", () => {
    const people = mergePeople({
      registered: [], estimates: [],
      agenda: [
        visit("1", "11911110000", "2026-12-20"),
        visit("2", "11922220000", "2026-11-01", { statusType: "MISSED" }),
        visit("3", "11933330000", "2026-11-01", { canceled: true }),
      ],
    }, now);
    expect(people.map((p) => p.patientAt)).toEqual([null, null, null]);
  });

  it("só estar no cadastro não faz ninguém paciente", () => {
    const registered = [{ Name: "Ana Exemplo", MobilePhone: "11944440000" }, { Name: "Sem telefone" }];
    expect(mergePeople({ registered, agenda: [], estimates: [] }, now)).toMatchObject([{ name: "Ana Exemplo", patientAt: null }]);
  });

  it("completa quem já conversou, sem trocar o nome nem a origem", async () => {
    db.state.leads.push({ id: "zap", phone: "551188887777", name: "Marquinhos", nameEditedAt: null, patientAt: null, lastVisitAt: null, isTest: false, originChannel: "whatsapp_qr" });
    const people = mergePeople({ registered: [], agenda: [visit("1", "11988887777", "2026-11-01", { statusType: "PRESENT" })], estimates: [estimate] }, now, rules);
    expect(await savePeople("t1", people, now)).toMatchObject({ created: 0, updated: 1 });
    expect(db.state.leads).toHaveLength(1);
    expect(db.state.leads[0]).toMatchObject({ name: "Marquinhos", originChannel: "whatsapp_qr", patientAt: new Date("2026-11-01T13:00:00Z") });
    expect([...db.state.records.values()].every((r) => r.leadId === "zap" && r.tenantId === "t1")).toBe(true);
  });

  it("cria quem é novo, marcado como importado, e rodar de novo não duplica", async () => {
    const people = mergePeople({ registered: [{ Name: "Ana Exemplo", MobilePhone: "11944440000" }], agenda: [], estimates: [] }, now);
    await savePeople("t1", people, now);
    expect(await savePeople("t1", people, now)).toEqual({ created: 0, updated: 0, changes: [] });
    expect(db.state.leads).toMatchObject([{ tenantId: "t1", originChannel: "clinicorp", importedAt: now }]);
    expect(db.state.leads[0]).not.toHaveProperty("birthDate");
  });
});

describe("cadastro de paciente", () => {
  it("lê a pessoa com código, nascimento e e-mail", () => {
    expect(patientOf({ PatientId: 42, Name: "Ana Exemplo", MobilePhone: "11944440000", BirthDate: "1984-03-12T00:00:00Z", Email: "Ana@Exemplo.com" }))
      .toMatchObject({ externalId: "42", birthDate: "1984-03-12", email: "ana@exemplo.com" });
  });

  it("ignora linha sem código ou sem telefone", () => {
    expect(patientOf({ Name: "Ana Exemplo", MobilePhone: "11944440000" })).toBeNull();
    expect(patientOf({ PatientId: 1, Name: "Ana Exemplo" })).toBeNull();
  });
});

describe("como conheceu", () => {
  it("reconhece as opções e não adivinha o resto", () => {
    expect(originFrom("Indicação de amigo")).toBe("referral");
    expect(originFrom("INSTAGRAM")).toBe("instagram");
    expect(originFrom("Rádio")).toBeNull();
  });
});
