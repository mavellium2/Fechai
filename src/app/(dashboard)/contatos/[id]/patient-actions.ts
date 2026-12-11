"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cpfDigits } from "@/lib/cpf";
import { encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/session";
import { isPastDate } from "@/lib/calendar-date";
import { SEXES } from "@/modules/client-profile/people";
import { PATIENT_RELATIONS } from "@/modules/contacts/patients";
import { leadWhereForUnits, memberUnitScope } from "@/modules/units/units";

type Result = { ok: boolean; error?: string; info?: string };

async function attendant() {
  const { tenantId, member } = await requirePermission("conversas:atender");
  return { tenantId, scope: await memberUnitScope(tenantId, member) };
}

const listed = (value: string, options: readonly { value: string }[]) => value === "" || options.some((item) => item.value === value);

/** Sexo e vínculo valem para qualquer paciente; vazio volta a "não informado". */
export async function savePatientMark(patientId: string, field: "sex" | "relation", value: string): Promise<Result> {
  const { tenantId, scope } = await attendant();
  const options = field === "sex" ? SEXES : field === "relation" ? PATIENT_RELATIONS : null;
  if (typeof patientId !== "string" || typeof value !== "string" || !options || !listed(value, options)) return { ok: false, error: "Escolha uma opção da lista." };
  const { count } = await prisma.patient.updateMany({
    where: { id: patientId, tenantId, ...(scope && { lead: leadWhereForUnits(scope) }) }, data: field === "sex" ? { sex: value || null } : { relation: value || null },
  });
  if (!count) return { ok: false, error: "Paciente não encontrado." };
  revalidatePath("/contatos/[id]", "page");
  return { ok: true };
}

/**
 * Paciente criado ou corrigido no Fechai. O que veio do Clinicorp não se edita
 * aqui: a próxima leitura devolveria o valor de lá.
 */
export async function savePatient(_prev: Result | null, form: FormData): Promise<Result> {
  const { tenantId, scope } = await attendant();
  const field = (key: string, max = 120) => String(form.get(key) ?? "").trim().slice(0, max);
  const [leadId, patientId, name, birthDate, email, sex, relation, document] =
    [field("leadId"), field("patientId"), field("name"), field("birthDate", 10), field("email"), field("sex"), field("relation"), field("cpf", 20)];
  if (!name) return { ok: false, error: "Informe o nome do paciente." };
  if (birthDate && !isPastDate(birthDate)) return { ok: false, error: "Confira a data de nascimento." };
  if (email && !email.includes("@")) return { ok: false, error: "Confira o e-mail." };
  if (!listed(sex, SEXES) || !listed(relation, PATIENT_RELATIONS)) return { ok: false, error: "Escolha uma opção da lista." };
  const cpf = document ? cpfDigits(document) : null;
  if (document && !cpf) return { ok: false, error: "CPF inválido." };
  if (!await prisma.lead.findFirst({ where: { id: leadId, tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) }, select: { id: true } })) {
    return { ok: false, error: "Contato não encontrado." };
  }
  const data = { name, birthDate: birthDate || null, email: email || null, sex: sex || null, relation: relation || null, ...(cpf && { cpf: encryptSecret(cpf) }) };
  if (patientId) {
    const { count } = await prisma.patient.updateMany({ where: { id: patientId, tenantId, leadId, externalProvider: "fechai" }, data });
    if (!count) return { ok: false, error: "Paciente não encontrado." };
  } else {
    await prisma.patient.create({ data: { tenantId, leadId, externalProvider: "fechai", externalId: randomUUID(), ...data } });
  }
  revalidatePath("/contatos/[id]", "page");
  return { ok: true, info: "Paciente salvo." };
}
