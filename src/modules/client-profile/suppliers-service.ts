import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { parseContacts, supplierKey, type ClientSupplierRow, type companySchema, type linkSchema, type SupplierContact } from "./suppliers";
import { todayInBrazil } from "./profile-view";

/** Empresas valem para o sistema todo. Quem chama já conferiu `requireSuperadmin`. */

const json = (contacts: SupplierContact[]) => contacts as unknown as Prisma.InputJsonArray;

export async function listClientSuppliers(tenantId: string): Promise<ClientSupplierRow[]> {
  const rows = await prisma.clientSupplier.findMany({ where: { tenantId }, include: { company: true }, orderBy: { createdAt: "desc" } });
  return rows.map((row) => ({
    id: row.id, service: row.service, startedOn: row.startedOn, endedOn: row.endedOn, endReason: row.endReason, note: row.note,
    company: row.company && { id: row.company.id, name: row.company.name, website: row.company.website, contacts: parseContacts(row.company.contacts) },
  }));
}

export const listCompanyNames = async () => (await prisma.supplierCompany.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map((row) => row.name);

/**
 * Grava o vínculo. Um atual por serviço: registrar outro encerra o anterior no
 * mês em que o novo começou (ou neste), com o motivo informado.
 */
export async function saveLink(input: { tenantId: string; data: z.output<typeof linkSchema>; actorLabel: string }): Promise<string | null> {
  const { tenantId, data, actorLabel } = input;
  return prisma.$transaction(async (tx) => {
    if (data.id && !(await tx.clientSupplier.findFirst({ where: { id: data.id, tenantId }, select: { id: true } }))) return null;
    let companyId: string | null = null;
    let label = "nenhum";
    if (!data.none) {
      const nameKey = supplierKey(data.companyName);
      const company = await tx.supplierCompany.upsert({ where: { nameKey }, update: {}, create: { name: data.companyName, nameKey } });
      companyId = company.id;
      label = company.name;
      const contacts = parseContacts(company.contacts);
      if (data.contact && !contacts.some((item) => supplierKey(item.name) === supplierKey(data.contact!.name))) {
        await tx.supplierCompany.update({ where: { id: company.id }, data: { contacts: json([...contacts, data.contact]) } });
      }
    }
    const link = {
      service: data.service, companyId, startedOn: data.startedOn, note: data.note,
      endedOn: data.ended ? data.endedOn : null, endReason: data.ended ? data.endReason : null,
    };
    if (!data.ended) {
      await tx.clientSupplier.updateMany({
        where: { tenantId, service: data.service, endedOn: null, ...(data.id ? { id: { not: data.id } } : {}) },
        data: { endedOn: data.startedOn ?? todayInBrazil().slice(0, 7), endReason: data.replacedReason },
      });
    }
    if (data.id) await tx.clientSupplier.updateMany({ where: { id: data.id, tenantId }, data: link });
    else await tx.clientSupplier.create({ data: { ...link, tenantId, createdByLabel: actorLabel } });
    return label;
  });
}

export async function removeLink(tenantId: string, id: string) {
  return (await prisma.clientSupplier.deleteMany({ where: { id, tenantId } })).count === 1;
}

/** Cada empresa com quem usa e quem já usou. */
export async function listCompanies() {
  const [companies, links] = await Promise.all([
    prisma.supplierCompany.findMany({ orderBy: { name: "asc" } }),
    systemScope("admin: clientes de cada empresa parceira", () => prisma.clientSupplier.findMany({
      where: { companyId: { not: null } },
      select: { companyId: true, service: true, startedOn: true, endedOn: true, endReason: true, tenant: { select: { id: true, name: true, profile: { select: { tradeName: true } } } } },
    })),
  ]);
  return companies.map((company) => ({
    id: company.id, name: company.name, website: company.website, instagram: company.instagram, notes: company.notes,
    contacts: parseContacts(company.contacts),
    clients: links.filter((link) => link.companyId === company.id).map((link) => ({
      tenantId: link.tenant.id, name: link.tenant.profile?.tradeName ?? link.tenant.name,
      service: link.service, startedOn: link.startedOn, endedOn: link.endedOn, endReason: link.endReason,
    })).sort((a, b) => Number(Boolean(a.endedOn)) - Number(Boolean(b.endedOn)) || a.name.localeCompare(b.name, "pt-BR")),
  }));
}
export type CompanyView = Awaited<ReturnType<typeof listCompanies>>[number];

export async function saveCompany(id: string | null, data: z.output<typeof companySchema>) {
  const { contacts, ...rest } = data;
  const values = { ...rest, nameKey: supplierKey(data.name), contacts: json(contacts) };
  try {
    if (!id) await prisma.supplierCompany.create({ data: values });
    else if (!(await prisma.supplierCompany.updateMany({ where: { id }, data: values })).count) return "not_found" as const;
    return "saved" as const;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "name_taken" as const;
    throw error;
  }
}

/** Empresa com cliente vinculado não sai: o histórico depende dela. */
export async function deleteCompany(id: string) {
  const used = await systemScope("admin: empresa em uso", () => prisma.clientSupplier.count({ where: { companyId: id } }));
  if (used) return null;
  const company = await prisma.supplierCompany.findUnique({ where: { id }, select: { name: true } });
  if (company) await prisma.supplierCompany.deleteMany({ where: { id } });
  return company?.name ?? null;
}
