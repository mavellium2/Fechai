import type { ContactLinkKind, LeadOriginChannel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordCrmTrail } from "@/modules/crm/trail";
import { teamMemberWhere } from "@/modules/team/members";
import { leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { canDeclareOrigin, DECLARED_ORIGINS, linkChoice } from "./relationship-shape";

type Scope = UnitScopeIds | null | undefined;

const contactWhere = (tenantId: string, id: string, scope: Scope) => ({ id, tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) });

export type SaveResult = "saved" | "unchanged" | "not_found" | "invalid";

/**
 * Responsável, origem informada e opt-out. A origem comprovada pelo sistema
 * (anúncio, WhatsApp, widget, disparo) nunca é sobrescrita.
 */
export async function saveRelationship({ tenantId, leadId, scope, actorUserId, ownerUserId, origin, optedOut, types, patient, now = new Date() }: {
  tenantId: string; leadId: string; scope: Scope; actorUserId?: string;
  ownerUserId: string | null; origin?: LeadOriginChannel; optedOut?: boolean; types?: string[]; patient?: boolean; now?: Date;
}): Promise<SaveResult> {
  const lead = await prisma.lead.findFirst({
    where: contactWhere(tenantId, leadId, scope),
    select: { ownerUserId: true, originChannel: true, optOutAt: true, types: true, patientAt: true, adOrigin: { select: { tenantId: true } } },
  });
  if (!lead) return "not_found";
  if (ownerUserId && ownerUserId !== lead.ownerUserId
    && !await prisma.user.findFirst({ where: { id: ownerUserId, ...teamMemberWhere(tenantId) }, select: { id: true } })) return "invalid";
  const changeOrigin = origin && origin !== lead.originChannel;
  if (changeOrigin && (!DECLARED_ORIGINS.includes(origin) || lead.adOrigin?.tenantId === tenantId
    || !canDeclareOrigin(lead.originChannel))) return "invalid";
  const changeOptOut = optedOut !== undefined && optedOut !== Boolean(lead.optOutAt);
  const changeTypes = types !== undefined && types.join() !== (lead.types ?? []).join();
  const changePatient = patient !== undefined && patient !== Boolean(lead.patientAt);
  if (!changeOrigin && !changeOptOut && !changeTypes && !changePatient && ownerUserId === lead.ownerUserId) return "unchanged";
  await prisma.lead.update({
    where: { id: leadId, tenantId },
    data: {
      ownerUserId,
      ...(changeOrigin ? { originChannel: origin } : {}),
      ...(changeTypes ? { types } : {}),
      ...(changePatient ? { patientAt: patient ? now : null } : {}),
      ...(changeOptOut ? { optOutAt: optedOut ? now : null, optOutById: optedOut ? actorUserId ?? null : null } : {}),
    },
  });
  // Opt-out fica registrado com quem fez (LGPD).
  if (changeOptOut && actorUserId) {
    await recordCrmTrail({ tenantId, leadId, event: "crm.opt_out_changed", actor: { kind: "user", userId: actorUserId }, meta: { optedOut } });
  }
  return "saved";
}

/** Só o opt-out, no interruptor "Aceita disparos". */
export async function setOptOut({ tenantId, leadId, scope, actorUserId, optedOut, now = new Date() }: {
  tenantId: string; leadId: string; scope: Scope; actorUserId: string; optedOut: boolean; now?: Date;
}): Promise<SaveResult> {
  const lead = await prisma.lead.findFirst({ where: contactWhere(tenantId, leadId, scope), select: { optOutAt: true } });
  if (!lead) return "not_found";
  if (optedOut === Boolean(lead.optOutAt)) return "unchanged";
  await prisma.lead.update({ where: { id: leadId, tenantId }, data: { optOutAt: optedOut ? now : null, optOutById: optedOut ? actorUserId : null } });
  // Fica registrado com quem fez (LGPD).
  await recordCrmTrail({ tenantId, leadId, event: "crm.opt_out_changed", actor: { kind: "user", userId: actorUserId }, meta: { optedOut } });
  return "saved";
}

export type LinkResult = "linked" | "not_found" | "invalid" | "exists" | "has_referrer";

/** Liga duas pessoas da conta. `choice` diz o que a outra é em relação a este contato. */
export async function linkContacts({ tenantId, leadId, otherId, choice, scope }: {
  tenantId: string; leadId: string; otherId: string; choice: string; scope: Scope;
}): Promise<LinkResult> {
  const option = linkChoice(choice);
  if (!option || leadId === otherId) return "invalid";
  const [self, other] = await Promise.all([leadId, otherId].map((id) =>
    prisma.lead.findFirst({ where: contactWhere(tenantId, id, scope), select: { id: true } })));
  if (!self || !other) return "not_found";
  const [fromLeadId, toLeadId] = option.outgoing ? [leadId, otherId] : [otherId, leadId];
  const kind: ContactLinkKind = option.kind;
  const pair = { OR: [{ fromLeadId, toLeadId }, { fromLeadId: toLeadId, toLeadId: fromLeadId }] };
  // Parentesco vale nos dois sentidos; os outros dois não podem se inverter.
  if (await prisma.contactLink.findFirst({ where: { tenantId, kind, ...pair }, select: { id: true } })) return "exists";
  if (kind === "referred" && await prisma.contactLink.findFirst({ where: { tenantId, kind, toLeadId }, select: { id: true } })) return "has_referrer";
  const created = await prisma.contactLink.createMany({ data: { tenantId, fromLeadId, toLeadId, kind }, skipDuplicates: true });
  return created.count ? "linked" : "exists";
}

export async function unlinkContacts({ tenantId, leadId, linkId, scope }: { tenantId: string; leadId: string; linkId: string; scope: Scope }) {
  if (!await prisma.lead.findFirst({ where: contactWhere(tenantId, leadId, scope), select: { id: true } })) return false;
  const { count } = await prisma.contactLink.deleteMany({ where: { id: linkId, tenantId, OR: [{ fromLeadId: leadId }, { toLeadId: leadId }] } });
  return count > 0;
}

/** Busca por nome ou telefone para escolher quem ligar, dentro das unidades da pessoa. */
export async function searchContactsToLink({ tenantId, leadId, term, scope }: { tenantId: string; leadId: string; term: string; scope: Scope }) {
  const text = term.trim().slice(0, 80);
  if (text.length < 2) return [];
  const digits = text.replace(/\D/g, "");
  return prisma.lead.findMany({
    where: {
      tenantId, isTest: false, id: { not: leadId },
      AND: [
        ...(scope ? [leadWhereForUnits(scope)] : []),
        { OR: [{ name: { contains: text, mode: "insensitive" } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] },
      ],
    },
    orderBy: [{ name: "asc" }, { id: "asc" }], take: 8,
    select: { id: true, name: true, phone: true },
  });
}
