import type { Metadata } from "next";
import { requireSuperadmin } from "@/lib/session";
import { listRoles, roleUsage } from "@/modules/client-profile/roles-service";
import { PageHeader } from "@/components/ui/page-header";
import { RolesManager } from "./RolesManager";

export const metadata: Metadata = { title: "Funções" };

/** Funções das pessoas dos clientes, valendo para o sistema todo. */
export default async function FuncoesPage() {
  await requireSuperadmin();
  const [roles, usage] = await Promise.all([listRoles(), roleUsage()]);
  return (
    <div className="w-full space-y-6">
      <PageHeader eyebrow="admin" title="Funções" />
      <RolesManager roles={roles.map((role) => ({ ...role, used: usage.get(role.id) ?? 0 }))} />
    </div>
  );
}
