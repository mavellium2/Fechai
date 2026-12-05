import type { Metadata } from "next";
import { requireSuperadmin } from "@/lib/session";
import { listCompanies } from "@/modules/client-profile/suppliers-service";
import { PageHeader } from "@/components/ui/page-header";
import { CompaniesManager } from "./CompaniesManager";

export const metadata: Metadata = { title: "Empresas" };

/** Agências, gestores de tráfego e softwares que atendem os clientes. */
export default async function EmpresasPage() {
  await requireSuperadmin();
  return (
    <div className="w-full space-y-6">
      <PageHeader eyebrow="admin" title="Empresas" />
      <CompaniesManager companies={await listCompanies()} />
    </div>
  );
}
