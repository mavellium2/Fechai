import { prisma } from "@/lib/prisma";
import { listRoles } from "@/modules/client-profile/roles-service";
import { supplierKey } from "@/modules/client-profile/suppliers";
import { signupRoleName, type SignupSupplier } from "./profile";

/**
 * Partes da ficha que ficam fora do `TenantProfile`: o software que usam e a
 * função de quem se cadastrou. Roda depois de a conta existir.
 */
export async function fillSignupRecords(input: {
  tenantId: string;
  user: { id: string; email: string; name: string | null; phone: string | null };
  jobFunction: string;
  suppliers: SignupSupplier[];
}) {
  const { tenantId, user } = input;
  for (const { service, companyName } of input.suppliers) {
    const company = companyName
      ? await prisma.supplierCompany.upsert({ where: { nameKey: supplierKey(companyName) }, update: {}, create: { name: companyName, nameKey: supplierKey(companyName) } })
      : null;
    await prisma.clientSupplier.create({ data: { tenantId, service, companyId: company?.id ?? null, createdByLabel: "cadastro" } });
  }

  const roleName = signupRoleName(input.jobFunction);
  const role = roleName ? (await listRoles()).find((item) => item.name === roleName) : null;
  if (role) {
    await prisma.clientPerson.create({
      data: { tenantId, userId: user.id, name: user.name ?? user.email, email: user.email, phone: user.phone, jobRoleIds: [role.id] },
    });
  }
}
