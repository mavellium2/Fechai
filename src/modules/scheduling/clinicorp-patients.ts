/**
 * Traz a base de pacientes do Clinicorp para Contatos. Lê pelos caminhos
 * disponíveis (aniversariantes, agenda, orçamentos), grava por telefone e nunca
 * envia mensagem. Rodar de novo atualiza sem duplicar, e nada é apagado.
 */
import { encryptSecret } from "@/lib/crypto";
import { cpfDigits } from "@/lib/cpf";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { withConversationContactLock } from "@/modules/agent-engine/conversation-lock";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { contactPhoneAliases } from "@/modules/whatsapp/contact-phone";
import { getClinicorpPatient, listClinicorpAgenda, listClinicorpEstimates, type ClinicorpAgendaItem } from "./clinicorp";
import { reflectInCrm, type RecordChange } from "./clinicorp-funnel";
import { breathe, cooldownMs, failurePauseMs } from "./clinicorp-pace";
import { birthDateFor, birthOf, mergePeople, originFrom, patientOf, type Birth, type Person } from "./clinicorp-people";

const DAY = 86_400_000;
const WINDOW = 30;
const TIME_ZONE = "America/Sao_Paulo";
const EVERY_MS = DAY;

const dayKey = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Períodos de 30 dias entre `back` dias atrás e `ahead` dias à frente. */
function windows(now: number, back: number, ahead: number) {
  const list: { from: string; to: string }[] = [];
  for (let start = -back; start < ahead; start += WINDOW) {
    list.push({ from: dayKey(now + start * DAY), to: dayKey(now + Math.min(start + WINDOW - 1, ahead) * DAY) });
  }
  return list;
}

export type PatientSyncResult = { ok: true; created: number; updated: number } | { ok: false; error: string };

/** `full`: a primeira leitura, com 12 meses de histórico. O cadastro inteiro vem depois, aos poucos. */
export async function syncClinicorpPatients(tenantId: string, { full, now = new Date() }: { full: boolean; now?: Date }): Promise<PatientSyncResult> {
  const time = now.getTime();
  const agenda: ClinicorpAgendaItem[] = [];
  for (const { from, to } of windows(time, full ? 365 : 30, 90)) {
    const read = await listClinicorpAgenda(tenantId, from, to, TIME_ZONE, { fresh: true });
    if (read.status !== "ok") return { ok: false, error: read.status === "error" ? read.error : "Clinicorp não conectado." };
    agenda.push(...read.items);
    await breathe();
  }
  const estimates: Record<string, unknown>[] = [];
  for (const { from, to } of windows(time, full ? 365 : 60, 0)) {
    const read = await listClinicorpEstimates(tenantId, from, to);
    if (!read.ok) return { ok: false, error: read.error };
    estimates.push(...read.data);
    await breathe();
  }
  const { changes, ...saved } = await savePeople(tenantId, mergePeople({ registered: [], agenda, estimates }, now), now);
  await reflectInCrm(tenantId, changes);
  await prisma.clinicorpIntegration.updateMany({
    where: { tenantId },
    // Depois da leitura completa, o histórico espera o ritmo das chamadas que ela fez.
    data: { patientsSyncedAt: now, ...(full ? { patientsFullAt: now, historyRetryAt: new Date(now.getTime() + cooldownMs(60)) } : {}) },
  });
  return { ok: true, ...saved };
}

type Existing = { id: string; name: string | null; nameEditedAt: Date | null; patientAt: Date | null; lastVisitAt: Date | null; birthDate: string | null; originChannel: string | null; isTest: boolean };
const existingSelect = { id: true, phone: true, name: true, nameEditedAt: true, patientAt: true, lastVisitAt: true, birthDate: true, originChannel: true, isTest: true } as const;

export async function savePeople(tenantId: string, people: Person[], now = new Date()) {
  const leads = await prisma.lead.findMany({ where: { tenantId }, select: existingSelect });
  const byPhone = new Map<string, Existing>(leads.map((lead) => [canonicalPhone(lead.phone), lead]));
  let created = 0;
  let updated = 0;
  // Só o que está neste lote: o histórico grava em partes e a tabela cresce.
  const ids = people.flatMap(({ records }) => records.map(({ externalId }) => externalId));
  const seen = new Map((await prisma.clinicorpRecord.findMany({ where: { tenantId, externalId: { in: ids } }, select: { kind: true, externalId: true, status: true } }))
    .map((row) => [`${row.kind}:${row.externalId}`, row.status]));
  const changes: RecordChange[] = [];

  for (const person of people) {
    let lead = byPhone.get(canonicalPhone(person.phone));
    if (!lead) {
      // A mesma trava do webhook: quem escreve durante a importação não vira dois contatos.
      const result = await withConversationContactLock(tenantId, person.phone, async (db) => {
        const found = await db.lead.findFirst({ where: { tenantId, phone: { in: contactPhoneAliases(person.phone) } }, select: existingSelect });
        if (found) return { lead: found, isNew: false };
        const row = await db.lead.create({
          data: {
            tenantId, phone: person.phone, name: person.name, originChannel: "clinicorp", importedAt: now,
            patientAt: person.patientAt, lastVisitAt: person.lastVisitAt,
          },
          select: existingSelect,
        });
        return { lead: row, isNew: true };
      });
      lead = result.lead;
      byPhone.set(canonicalPhone(person.phone), lead);
      if (result.isNew) created++;
    }
    if (lead.isTest) continue;

    // Só completa quem ainda não tem origem de verdade.
    const origin = lead.originChannel === "clinicorp"
      ? person.patients?.map(({ howDidMeet, referredBy }) => howDidMeet ? originFrom(howDidMeet) : referredBy ? "referral" as const : null).find(Boolean)
      : null;
    const data = {
      ...(origin && { originChannel: origin }),
      ...(!lead.name && !lead.nameEditedAt && person.name ? { name: person.name } : {}),
      ...(person.patientAt && (!lead.patientAt || person.patientAt < lead.patientAt) ? { patientAt: person.patientAt } : {}),
      ...(person.lastVisitAt && (!lead.lastVisitAt || person.lastVisitAt > lead.lastVisitAt) ? { lastVisitAt: person.lastVisitAt } : {}),
      ...(!lead.birthDate && birthDateFor(lead.name, person.births) ? { birthDate: birthDateFor(lead.name, person.births)! } : {}),
    };
    if (Object.keys(data).length) {
      await prisma.lead.updateMany({ where: { tenantId, id: lead.id }, data });
      Object.assign(lead, data);
      updated++;
    }

    for (const { externalId, ...seenPatient } of person.patients ?? []) {
      // Nascimento do contato serve quando é a mesma pessoa.
      const birthDate = lead.birthDate && birthDateFor(seenPatient.name, [{ name: lead.name ?? "", date: lead.birthDate }]);
      const values = { leadId: lead.id, ...seenPatient };
      await prisma.patient.upsert({
        where: { tenantId_externalProvider_externalId: { tenantId, externalProvider: "clinicorp", externalId } },
        create: { tenantId, externalProvider: "clinicorp", externalId, ...values, ...(birthDate && { birthDate }) },
        update: values,
      });
    }

    for (const item of person.records) {
      const { kind, externalId, ...record } = item;
      if (seen.get(`${kind}:${externalId}`) !== record.status) changes.push({ leadId: lead.id, record: item });
      await prisma.clinicorpRecord.upsert({
        where: { tenantId_kind_externalId: { tenantId, kind, externalId } },
        create: { tenantId, leadId: lead.id, kind, externalId, ...record },
        update: record,
      });
    }
  }
  return { created, updated, changes };
}

/**
 * Guarda cada pessoa do cadastro no contato do telefone dela e preenche o
 * nascimento do contato quando o nome bate. Não cria contato.
 */
export async function savePatients(tenantId: string, rows: Record<string, unknown>[]) {
  const patients = rows.flatMap((row) => patientOf(row) ?? []);
  if (!patients.length) return { patients: 0, births: 0 };
  const leads = await prisma.lead.findMany({ where: { tenantId, isTest: false }, select: { id: true, phone: true, name: true, birthDate: true } });
  const byPhone = new Map(leads.map((lead) => [canonicalPhone(lead.phone), lead]));
  const births = new Map<string, Birth[]>();
  let saved = 0;
  for (const { phone, externalId, ...person } of patients) {
    const lead = byPhone.get(canonicalPhone(phone));
    if (!lead) continue;
    // Sexo e o que a equipe completar depois ficam fora do `update`.
    const data = { leadId: lead.id, name: person.name, ...(person.birthDate && { birthDate: person.birthDate }), ...(person.email && { email: person.email }) };
    await prisma.patient.upsert({
      where: { tenantId_externalProvider_externalId: { tenantId, externalProvider: "clinicorp", externalId } },
      create: { tenantId, externalProvider: "clinicorp", externalId, ...data },
      update: data,
    });
    saved++;
    if (person.birthDate) births.set(lead.id, [...(births.get(lead.id) ?? []), { name: person.name, date: person.birthDate }]);
  }
  let filled = 0;
  for (const lead of leads) {
    const birthDate = lead.birthDate ? null : birthDateFor(lead.name, births.get(lead.id));
    if (!birthDate) continue;
    await prisma.lead.updateMany({ where: { tenantId, id: lead.id, birthDate: null }, data: { birthDate } });
    filled++;
  }
  return { patients: saved, births: filled };
}

/** Nascimento, e-mail e CPF de uma pessoa já identificada: uma chamada por pessoa. */
export async function completePatient(tenantId: string, patient: { id: string; externalId: string }, now = new Date()) {
  const found = await getClinicorpPatient(tenantId, patient.externalId);
  if (!found.ok) return { ok: false as const, error: found.error };
  const birthDate = found.data ? birthOf(found.data)?.date : null;
  const cpf = cpfDigits(found.data?.OtherDocumentId);
  const email = typeof found.data?.Email === "string" && found.data.Email.includes("@") ? found.data.Email.trim() : null;
  await prisma.patient.updateMany({
    where: { tenantId, id: patient.id },
    data: { detailsAt: now, ...(birthDate && { birthDate }), ...(email && { email }), ...(cpf && { cpf: encryptSecret(cpf) }) },
  });
  return { ok: true as const, birth: !!birthDate, cpf: !!cpf, document: !!found.data?.OtherDocumentId };
}

/** Varredura do worker: conta recém-conectada na hora, as demais uma vez por dia. */
export async function scanClinicorpPatients(now = new Date()) {
  const due = await systemScope("importação de pacientes do Clinicorp", () => prisma.clinicorpIntegration.findMany({
    where: {
      tenant: { status: "active" },
      OR: [{ patientsSyncedAt: null }, { patientsSyncedAt: { lt: new Date(now.getTime() - EVERY_MS) } }],
    },
    select: { tenantId: true, patientsFullAt: true },
  }));
  let synced = 0;
  for (const { tenantId, patientsFullAt } of due) {
    let ok = false;
    let failure = "";
    try {
      const result = await syncClinicorpPatients(tenantId, { full: !patientsFullAt, now });
      ok = result.ok;
      if (result.ok) synced++;
      else console.error("[clinicorp] pacientes não importados:", failure = result.error);
    } catch (error) {
      console.error("[clinicorp] importação de pacientes falhou", error);
    }
    if (!ok) {
      // `patientsFullAt` não muda: a leitura completa continua pendente.
      await prisma.clinicorpIntegration.updateMany({ where: { tenantId }, data: { patientsSyncedAt: new Date(now.getTime() - EVERY_MS + failurePauseMs(failure)) } });
    }
  }
  return { accounts: due.length, synced };
}
