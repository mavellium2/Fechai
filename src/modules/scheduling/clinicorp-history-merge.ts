import { prisma } from "@/lib/prisma";
import { normalizeCrmPhone } from "@/modules/crm/manual-leads";
import { parseMonthlyAssumptions } from "@/modules/reports/monthly-config";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import type { ClinicorpAgendaItem } from "./clinicorp";
import { mergePeople } from "./clinicorp-people";
import { dayKeyInZone } from "@/lib/time";

type Row = Record<string, unknown>;
const patientKey = (id: unknown) =>
  (typeof id === "string" || (typeof id === "number" && Number.isSafeInteger(id))) &&
  /^[1-9]\d*$/.test(String(id)) ? String(id) : null;
const phoneOf = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? normalizeCrmPhone(String(value)) : null;

/** O código identifica a pessoa dentro da conta. Nomes nunca são uma chave.
 * Um número divergente não pode transferir o histórico de uma família para outra. */
async function resolvePatientPhones(tenantId: string, sources: [unknown, unknown][]) {
  const phones = new Map<string, string | null>();
  function remember(id: unknown, rawPhone: unknown) {
    const key = patientKey(id);
    if (!key) return;
    const phone = phoneOf(rawPhone);
    const previous = phones.get(key);
    if (phone && previous && canonicalPhone(phone) !== canonicalPhone(previous)) {
      phones.set(key, null);
    } else if (previous === undefined || previous === "") {
      phones.set(key, phone ?? "");
    }
  }
  for (const [id, phone] of sources) remember(id, phone);
  const patients = phones.size ? await prisma.patient.findMany({
    where: { tenantId, externalProvider: "clinicorp", externalId: { in: [...phones.keys()] }, lead: { tenantId } },
    select: { externalId: true, lead: { select: { phone: true, isTest: true } } },
  }) : [];
  for (const patient of patients) {
    if (patient.lead.isTest) phones.set(patient.externalId, null);
    else remember(patient.externalId, patient.lead.phone);
  }
  return (id: unknown, raw: unknown) => {
    const key = patientKey(id);
    return key ? phones.get(key) || null : phoneOf(raw);
  };
}

export async function resolveRegisteredPatients(tenantId: string, rows: Row[]) {
  const resolve = await resolvePatientPhones(tenantId, rows.map(row => [row.PatientId, row.MobilePhone]));
  return rows.map(row => ({ ...row, MobilePhone: resolve(row.PatientId, row.MobilePhone) }));
}

export async function mergeClinicorpHistory(
  tenantId: string, agenda: ClinicorpAgendaItem[], estimates: Row[], now: Date,
) {
  const [resolve, revisions] = await Promise.all([
    resolvePatientPhones(tenantId, [
      ...agenda.map((item): [unknown, unknown] => [item.patientId, item.phone]),
      ...estimates.map((item): [unknown, unknown] => [item.PatientId, item.PatientMobilePhone]),
    ]),
    agenda.length ? prisma.monthlyRoiReport.findMany({
      where: { tenantId }, orderBy: { month: "desc" }, select: { month: true, assumptions: true },
    }) : [],
  ]);
  const rules = revisions.map(row => ({ month: row.month, config: parseMonthlyAssumptions(row.assumptions) }));
  return mergePeople({
    registered: [],
    agenda: agenda.map(item => ({ ...item, phone: resolve(item.patientId, item.phone) })),
    estimates: estimates.map(item => ({ ...item, PatientMobilePhone: resolve(item.PatientId, item.PatientMobilePhone) })),
  }, now, date => {
    const month = dayKeyInZone(date, "America/Sao_Paulo").slice(0, 7);
    return rules.find(rule => rule.month <= month)?.config;
  });
}
