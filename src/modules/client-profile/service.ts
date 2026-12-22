import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ADDRESS_FIELDS, diffFields, type Cnae, type CompanyData, type ProfileSection } from "./fields";

/** Perfil do cliente. Quem chama já conferiu `requireSuperadmin`. */

const ADDRESS_SELECT = { zipCode: true, street: true, addressNumber: true, complement: true, neighborhood: true, city: true, state: true } as const;

export type ProfileSource = "cadastro" | "admin" | "pesquisa" | "sistema";
type Actor = { id: string; label: string } | null;

const HISTORY_LIMIT = 100;

export async function getClientProfile(tenantId: string) {
  const [tenant, history, teamProfiles] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true, name: true, planKey: true, status: true, createdAt: true, ...ADDRESS_SELECT,
        businessSegment: true, profile: true, signupAnswers: true, clinicSurvey: true, referralSource: true, referralSourceOther: true,
        users: {
          where: { tenantId, teamRole: "OWNER" },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { document: true, whatsappOptInAt: true, termsAcceptedAt: true },
        },
      },
    }),
    prisma.tenantProfileHistory.findMany({ where: { tenantId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: HISTORY_LIMIT }),
    prisma.user.findMany({
      where: { tenantId, active: true, usesProduct: true, workProfile: { not: Prisma.DbNull } },
      select: { id: true, name: true, email: true, workProfile: true },
      orderBy: { name: "asc" },
    }),
  ]);
  if (!tenant) return null;

  const profile = tenant.profile;
  // Outras seções podem criar o perfil antes de a Identificação ser salva.
  const identified = profile?.tradeName != null;
  const owner = tenant.users[0];
  // Sem perfil, o formulário abre com o que já se sabe da conta; só vale depois de salvo.
  const values = {
    identification: {
      tradeName: identified ? profile.tradeName : tenant.name,
      legalName: profile?.legalName ?? null,
      cnpj: identified ? profile.cnpj : owner?.document ?? null,
      foundedOn: profile?.foundedOn ?? null,
      cnaes: (profile?.cnaes ?? null) as Cnae[] | null,
      companyData: (profile?.companyData ?? null) as CompanyData | null,
      zipCode: tenant.zipCode,
      street: tenant.street,
      addressNumber: tenant.addressNumber,
      complement: tenant.complement,
      neighborhood: tenant.neighborhood,
      city: tenant.city,
      state: tenant.state,
    },
    business: {
      niche: profile?.niche ?? (tenant.businessSegment === "imobiliaria" ? "imobiliaria" : null),
      nicheOther: profile?.nicheOther ?? null,
      specialties: profile?.specialties ?? [],
      serviceModel: profile?.serviceModel ?? null,
      unitCount: profile?.unitCount ?? null,
      professionalCount: profile?.professionalCount ?? null,
      attendantCount: profile?.attendantCount ?? null,
      openingHours: profile?.openingHours ?? null,
    },
  };
  return { tenant, values, history, teamProfiles };
}

export async function saveProfileSection(input: {
  tenantId: string;
  section: Extract<ProfileSection, "identification" | "business">;
  /** Já validado pelo esquema da seção. */
  data: Record<string, unknown>;
  source: ProfileSource;
  actor: Actor;
}): Promise<{ ok: true; changed: string[] } | { ok: false; problem: "not_found" | "cnpj_taken" }> {
  const { tenantId, section, source, actor } = input;
  try {
    return await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { ...ADDRESS_SELECT, profile: true } });
      if (!tenant) return { ok: false as const, problem: "not_found" as const };

      const { profile, ...address } = tenant;
      const before: Record<string, unknown> = { ...(profile ?? {}), ...address };
      const changes = diffFields(before, input.data);
      if (!changes.length) return { ok: true as const, changed: [] };

      // O endereço é do `Tenant`; o resto é do perfil.
      const addressData: Record<string, unknown> = {};
      const profileData = { ...input.data };
      for (const field of ADDRESS_FIELDS) {
        if (!(field in profileData)) continue;
        addressData[field] = profileData[field];
        delete profileData[field];
      }
      // Coluna JSON vazia é `DbNull`, não `null`.
      for (const field of ["openingHours", "cnaes", "companyData"]) {
        if (profileData[field] === null) profileData[field] = Prisma.DbNull;
      }
      const data = profileData as Prisma.TenantProfileUncheckedUpdateInput;
      await tx.tenantProfile.upsert({
        where: { tenantId },
        create: { ...(data as Prisma.TenantProfileUncheckedCreateInput), tenantId },
        update: data,
      });
      if (section === "identification") {
        await tx.tenant.update({ where: { id: tenantId }, data: addressData as Prisma.TenantUpdateInput });
      }
      await tx.tenantProfileHistory.createMany({
        data: changes.map((change) => ({
          tenantId,
          section,
          field: change.field,
          oldValue: change.oldValue === null ? Prisma.DbNull : (change.oldValue as Prisma.InputJsonValue),
          newValue: change.newValue === null ? Prisma.DbNull : (change.newValue as Prisma.InputJsonValue),
          source,
          changedById: actor?.id ?? null,
          changedByLabel: actor?.label ?? null,
        })),
      });
      return { ok: true as const, changed: changes.map((change) => change.field) };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const target = String((error.meta as { target?: unknown })?.target ?? "");
      if (target.includes("cnpj")) return { ok: false, problem: "cnpj_taken" };
    }
    throw error;
  }
}
