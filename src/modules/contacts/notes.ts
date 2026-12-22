import { prisma } from "@/lib/prisma";
import { leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { NOTE_MAX } from "./note-limits";

type Scope = { tenantId: string; leadId: string; scope: UnitScopeIds | null | undefined };

function findContact({ tenantId, leadId, scope }: Scope) {
  return prisma.lead.findFirst({
    where: { id: leadId, tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) },
    select: { id: true, name: true, phone: true },
  });
}

export async function addNote(input: Scope & { patientName?: string; text: string; author: { userId?: string; label: string } }) {
  const text = input.text.trim();
  if (!text) return { ok: false as const, error: "Escreva a anotação antes de salvar." };
  if (text.length > NOTE_MAX) return { ok: false as const, error: `Anotação muito longa (máx. ${NOTE_MAX} caracteres).` };
  if (!(await findContact(input))) return { ok: false as const, error: "Contato não encontrado." };
  await prisma.leadNote.create({ data: { tenantId: input.tenantId, leadId: input.leadId, text, authorUserId: input.author.userId ?? null, authorLabel: input.author.label, ...(input.patientName?.trim() && { patientName: input.patientName.trim().slice(0, 120) }) } });
  return { ok: true as const };
}

export async function removeNote(input: Scope & { noteId: string }) {
  const contact = await findContact(input);
  if (!contact) return null;
  const removed = await prisma.leadNote.deleteMany({ where: { id: input.noteId, tenantId: input.tenantId, leadId: input.leadId } });
  return removed.count ? contact : null;
}
