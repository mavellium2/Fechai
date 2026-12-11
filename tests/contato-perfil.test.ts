import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findLead: vi.fn(), createNote: vi.fn(), deleteNotes: vi.fn(), notes: vi.fn(), appointments: vi.fn(),
  transitions: vi.fn(), audits: vi.fn(), users: vi.fn(), message: vi.fn(), messages: vi.fn(), broadcasts: vi.fn(), links: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findFirst: mocks.findLead },
    leadNote: { findMany: mocks.notes, create: mocks.createNote, deleteMany: mocks.deleteNotes },
    appointment: { findMany: mocks.appointments },
    leadTransition: { findMany: mocks.transitions },
    auditLog: { findMany: mocks.audits },
    user: { findMany: mocks.users },
    message: { findFirst: mocks.message, findMany: mocks.messages },
    broadcastRecipient: { findMany: mocks.broadcasts },
    contactLink: { findMany: mocks.links },
    clinicorpRecord: { findMany: async () => [] },
    patient: { findMany: async () => [] },
  },
}));

import { attendedPeople, buildContactHistory, type ContactAppointment } from "@/modules/contacts/history";
import { addNote, removeNote } from "@/modules/contacts/notes";
import { loadContactProfile } from "@/modules/contacts/profile";
import { personalValues, readPersonalForm } from "@/modules/contacts/personal";

const day = (value: number) => new Date(`2026-12-${String(value).padStart(2, "0")}T15:00:00Z`);
const appointment = (over: Partial<ContactAppointment>): ContactAppointment => ({
  id: "a1", title: "Consulta", patientName: null, procedure: null, kind: "evaluation", startsAt: day(10), createdAt: day(1),
  updatedAt: day(1), status: "scheduled", rescheduledAt: null, confirmedAt: null, attendance: "unknown", attendanceAt: null, ...over,
});
const restricted = { ids: ["u2"], primaryId: "u1" };

beforeEach(() => {
  vi.clearAllMocks();
  for (const list of [mocks.notes, mocks.appointments, mocks.transitions, mocks.audits, mocks.users, mocks.messages, mocks.broadcasts, mocks.links]) list.mockResolvedValue([]);
  mocks.deleteNotes.mockResolvedValue({ count: 1 });
});

describe("pessoas atendidas pelo contato", () => {
  it("junta o mesmo nome, ignora cancelados e agendamentos sem nome", () => {
    const people = attendedPeople([
      appointment({ id: "1", patientName: "João Souza", startsAt: day(3) }),
      appointment({ id: "2", patientName: " joão  souza ", startsAt: day(9), procedure: "Limpeza" }),
      appointment({ id: "3", patientName: "Ana", status: "canceled" }),
      appointment({ id: "4" }),
    ]);
    expect(people).toEqual([{ name: "joão souza", appointments: 2, lastAt: day(9), lastSubject: "Limpeza" }]);
  });
});

describe("histórico do contato", () => {
  it("ordena do mais recente ao mais antigo e conta cada passo do agendamento", () => {
    const history = buildContactHistory({
      lead: { createdAt: day(1), disqualifiedAt: null },
      firstMessageAt: null,
      notes: [{ id: "n1", text: "Prefere à tarde", authorLabel: "Bia", createdAt: day(12) }],
      appointments: [appointment({ createdAt: day(2), confirmedAt: day(9), attendance: "attended", attendanceAt: day(10), patientName: "João" })],
      transitions: [{ id: "t1", createdAt: day(3), fromStage: { name: "Novo" }, toStage: { name: "Agendado" }, lossReasonLabel: null }],
      trail: [{ id: "e1", createdAt: day(4), event: "handoff.requested", actorId: null, actorRole: "SYSTEM", meta: { trigger: "agent" } }],
      names: new Map(),
    });
    expect(history.map((entry) => entry.kind)).toEqual(["nota", "consulta", "consulta", "atendimento", "etapa", "consulta", "contato"]);
    expect(history[0]).toMatchObject({ noteId: "n1", title: "Prefere à tarde", details: "Bia" });
    expect(history[1]!.title).toContain("Compareceu");
    expect(history[1]!.details).toBe("Avaliação · Atendido: João");
  });
});

describe("recorte do perfil e das anotações", () => {
  it("busca o contato na conta, fora do chat de teste e nas unidades da pessoa", async () => {
    mocks.findLead.mockResolvedValue(null);
    expect(await loadContactProfile({ tenantId: "t1", leadId: "l1", scope: restricted, showCrm: true })).toBeNull();
    expect(mocks.findLead.mock.calls[0]![0].where).toMatchObject({ id: "l1", tenantId: "t1", isTest: false, conversation: expect.anything() });
    expect(mocks.notes).not.toHaveBeenCalled();
  });

  it("sem CRM, não mostra etapa, etiqueta nem o histórico delas", async () => {
    mocks.findLead.mockResolvedValue({ id: "l1", phone: "5511999999999", createdAt: day(1), disqualifiedAt: null, adOrigin: null, conversation: null,
      stage: { name: "Novo" }, leadTags: [{ tag: { name: "VIP" } }] });
    const contact = await loadContactProfile({ tenantId: "t1", leadId: "l1", scope: undefined, showCrm: false });
    expect(contact!.lead).toMatchObject({ stage: null, tags: [] });
    expect(mocks.transitions).not.toHaveBeenCalled();
    expect(mocks.audits.mock.calls[0]![0].where.event.in).not.toContain("crm.tag_changed");
  });

  it("não anota nem apaga em contato fora do recorte, e recusa texto vazio", async () => {
    mocks.findLead.mockResolvedValue(null);
    const base = { tenantId: "t1", leadId: "l1", scope: restricted };
    expect(await addNote({ ...base, text: "oi", author: { label: "Bia" } })).toMatchObject({ ok: false });
    expect(await removeNote({ ...base, noteId: "n1" })).toBeNull();
    expect(await addNote({ ...base, text: "  ", author: { label: "Bia" } })).toMatchObject({ ok: false });
    expect(mocks.createNote).not.toHaveBeenCalled();
    expect(mocks.deleteNotes).not.toHaveBeenCalled();
  });

  it("grava e apaga a anotação sempre com a conta e o contato no filtro", async () => {
    mocks.findLead.mockResolvedValue({ id: "l1", name: "Ana", phone: "5511999999999" });
    const base = { tenantId: "t1", leadId: "l1", scope: undefined };
    await addNote({ ...base, text: " Ligou ", author: { userId: "u1", label: "Bia" } });
    expect(mocks.createNote).toHaveBeenCalledWith({ data: { tenantId: "t1", leadId: "l1", text: "Ligou", authorUserId: "u1", authorLabel: "Bia" } });
    await removeNote({ ...base, noteId: "n1" });
    expect(mocks.deleteNotes).toHaveBeenCalledWith({ where: { id: "n1", tenantId: "t1", leadId: "l1" } });
  });
});

describe("informações da pessoa do contato", () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    return data;
  };

  it("junta nome e sobrenome, guarda o CEP só com dígitos e o vazio como nulo", () => {
    expect(readPersonalForm(form({ firstName: " Ana ", lastName: "Souza Lima", sex: "feminino", birthDate: "1990-04-02", zipCode: "01310-100", state: "sp" })))
      .toMatchObject({ name: "Ana Souza Lima", data: { lastName: "Souza Lima", sex: "feminino", birthDate: "1990-04-02", zipCode: "01310100", state: "SP", street: null } });
  });

  it("recusa sem nome, data futura e CEP incompleto", () => {
    for (const fields of [{ firstName: "" }, { firstName: "Ana", birthDate: "2999-01-01" }, { firstName: "Ana", zipCode: "0131" }] as Record<string, string>[]) {
      expect(readPersonalForm(form(fields))).toHaveProperty("error");
    }
  });

  it("separa o sobrenome; se o nome mudou em outra tela, mostra o nome inteiro", () => {
    expect(personalValues("Ana Souza", { lastName: "Souza" })).toMatchObject({ firstName: "Ana", lastName: "Souza" });
    expect(personalValues("Ana Maria", { lastName: "Souza" })).toMatchObject({ firstName: "Ana Maria", lastName: "" });
  });
});
