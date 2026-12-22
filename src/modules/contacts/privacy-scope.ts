import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Member } from "@/lib/session";
import { leadWhereForUnits, unitsOfMember, type UnitScopeIds } from "@/modules/units/units";

/** Leitura de privacidade sem criar nem atualizar a unidade principal. */
export async function readContactPrivacyUnitScope(
  tenantId: string,
  member: Pick<Member, "userId" | "teamRole">,
  db: Pick<Prisma.TransactionClient, "unit" | "userUnit"> = prisma,
): Promise<UnitScopeIds | null> {
  const ids = await unitsOfMember(tenantId, member.userId, member.teamRole, db);
  if (!ids) return null;
  const primary = await db.unit.findFirst({
    where: { tenantId, isPrimary: true }, select: { id: true }, orderBy: { createdAt: "asc" },
  });
  return { ids, primaryId: primary?.id ?? "" };
}

export function contactPrivacyWhere(tenantId: string, leadId: string, units: UnitScopeIds | null) {
  const contact = {
    id: leadId, tenantId, isTest: false, tenant: { status: "active" },
    ...(units && leadWhereForUnits(units)),
  } satisfies Prisma.LeadWhereInput;
  const conversation = { tenantId, leadId, isTest: false, lead: contact } satisfies Prisma.ConversationWhereInput;
  return { contact, conversation };
}
