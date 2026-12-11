import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ clinicorpRecord: { findMany: async () => [] },
    lead: { findMany: vi.fn() }, whatsappBlockedNumber: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { contactsLabel } from "@/modules/contacts/labels";
import { loadContactList, type ContactListQuery } from "@/modules/contacts/list";
import { trailEntry } from "@/modules/crm/trail-text";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";

const now = new Date("2026-12-05T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
const stage = (key: string, outcome: string) => ({ stageChangedAt: daysAgo(1), stage: { outcome, pipeline: { key } } });

function lead(id: string, extra: Record<string, unknown> = {}) {
  return {
    id, phone: `55119700000${id}`, createdAt: daysAgo(10), optOutAt: null, disqualifiedAt: null,
    conversation: null, appointments: [], opportunities: [], tasks: [], ownerUser: null, ...extra,
  };
}

const query = (extra: Partial<ContactListQuery> = {}) => loadContactList({
  tenantId: "tenant-1", scope: undefined, search: "", showCrm: true, funnels: true, tab: "todos", withoutNext: null, now, ...extra,
});
const ids = (list: Awaited<ReturnType<typeof query>>) => list.rows.map(({ lead }) => lead.id);

beforeEach(() => {
  vi.resetAllMocks();
  db.whatsappBlockedNumber.findMany.mockResolvedValue([{ phone: canonicalPhone("551197000005") }]);
  db.lead.findMany.mockResolvedValue([
    lead("1"),
    lead("2", { tasks: [{ text: "Ligar", dueAt: now, channel: "call" }] }),
    lead("3", { createdAt: daysAgo(200), opportunities: [stage("treatment", "won")] }),
    lead("4", { optOutAt: now }),
    lead("5"),
    lead("6", { conversation: { followUpReason: "stop", messages: [] } }),
    lead("7", { disqualifiedAt: now }),
    lead("8", { createdAt: daysAgo(400), opportunities: [stage("treatment", "open")] }),
  ]);
});

describe("sem próximo passo", () => {
  it("deixa de fora quem tem contato marcado, opt-out, bloqueio ou está fora do perfil", async () => {
    const all = await query({ withoutNext: "all" });
    expect(ids(all)).toEqual(["1", "3", "8"]);
    // Mudar de etapa não é interação: 3 e 8 são antigos.
    expect(all.withoutNext).toEqual({ recent: 1, all: 3 });
  });

  it("destaca quem teve interação nos últimos 90 dias; ex-paciente continua valendo", async () => {
    db.lead.findMany.mockResolvedValue([
      lead("1"),
      lead("3", { createdAt: daysAgo(200), opportunities: [stage("treatment", "won")] }),
      lead("9", { createdAt: daysAgo(200), appointments: [{ startsAt: daysAgo(30) }] }),
    ]);
    expect(ids(await query({ withoutNext: "recent" }))).toEqual(["1", "9"]);
    expect(ids(await query({ withoutNext: "all", tab: "inativos" }))).toEqual(["3"]);
  });

  it("conta por situação e filtra pela aba", async () => {
    const list = await query({ tab: "ativos" });
    expect(ids(list)).toEqual(["8"]);
    expect(list.tabCounts).toEqual({ todos: 8, leads: 6, ativos: 1, inativos: 1, influenciadores: 0, parceiros: 0, fornecedores: 0 });
  });

  it("sem CRM não mostra próximo contato; sem funis só mostra a situação de quem é paciente", async () => {
    const withoutCrm = await query({ showCrm: false, funnels: false, withoutNext: "all" });
    expect(withoutCrm.rows).toHaveLength(8);
    expect(withoutCrm.rows[1]).toMatchObject({ next: null, missingNext: false, situation: null });
    expect(db.whatsappBlockedNumber.findMany).not.toHaveBeenCalled();
    expect(ids(await query({ funnels: false, tab: "ativos" }))).toEqual(["8"]);
  });
});

describe("rótulos", () => {
  it("chama de Contatos na odontologia, onde há paciente e quem não é", () => {
    expect(contactsLabel("odontologia")).toBe("Contatos");
    expect(contactsLabel(null)).toBe("Contatos");
    expect(contactsLabel("imobiliaria")).toBe("Clientes");
    expect(contactsLabel("outro")).toBe("Clientes");
  });

  it("nomeia cada mudança de tarefa na linha do tempo", () => {
    const title = (action: string) => trailEntry({ event: "crm.task_changed", actorId: null, actorRole: null, meta: { action } }, new Map()).title;
    expect(["create", "reschedule", "complete", "cancel"].map(title)).toEqual(["Tarefa criada", "Tarefa reagendada", "Tarefa concluída", "Tarefa cancelada"]);
  });
});
