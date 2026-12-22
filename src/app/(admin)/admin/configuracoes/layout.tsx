import { PageHeader } from "@/components/ui/page-header";
import { requireSuperadmin } from "@/lib/session";
import { AdminSettingsNav } from "./AdminSettingsNav";

/** Moldura de Configurações do admin: título, menu das seções e uma seção por rota. */
export default async function AdminSettingsLayout({ children }: { children: React.ReactNode }) {
  await requireSuperadmin();

  return (
    <div className="@container w-full space-y-4">
      <PageHeader eyebrow="configurações" title="Configurações" />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 @4xl:grid-cols-[18rem_minmax(0,1fr)]">
        <AdminSettingsNav />
        {/* Outro contêiner: cada seção se ajusta à largura que sobra ao lado do menu. */}
        <div className="@container min-w-0">{children}</div>
      </div>
    </div>
  );
}
