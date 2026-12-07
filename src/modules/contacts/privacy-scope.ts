import type { Prisma } from "@prisma/client";
import { leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";

export function contactPrivacyWhere(tenantId: string, leadId: string, units: UnitScopeIds | null) {
  const contact = {
    id: leadId, tenantId, isTest: false, tenant: { status: "active" },
    ...(units && leadWhereForUnits(units)),
  } satisfies Prisma.LeadWhereInput;
  const conversation = { tenantId, leadId, isTest: false, lead: contact } satisfies Prisma.ConversationWhereInput;
  return { contact, conversation };
}
