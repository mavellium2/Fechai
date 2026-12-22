import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { requirePagePermission } from "@/lib/session";
import { memberUnitScope } from "@/modules/units/units";
import { MAX_CONTACT_IMPORT } from "@/modules/contacts/import";
import { ImportContacts } from "./ImportContacts";

export const metadata: Metadata = { title: "Importar contatos" };

export default async function ImportarContatosPage() {
  const { tenantId, member } = await requirePagePermission("conversas:atender");
  const scope = await memberUnitScope(tenantId, member);
  // Mesma regra do cadastro manual: planilha entra na unidade principal.
  if (scope?.ids && !scope.ids.includes(scope.primaryId)) notFound();

  return (
    <div className="mx-auto w-full max-w-[60rem] space-y-5">
      <PageHeader
        eyebrow="contatos"
        title="Importar contatos"
        actions={<ButtonLink variant="ghost" size="sm" href="/contatos"><ArrowLeft size={14} aria-hidden />Todos os contatos</ButtonLink>}
      />
      <Card className="settings-surface min-w-0 p-5 lg:p-6">
        <CardTitle hint={`Excel (.xlsx) com as colunas nome e telefone na primeira linha. Até ${MAX_CONTACT_IMPORT} contatos por vez, 2 MB, primeira aba.`}>
          Adicionar vários contatos de uma vez
        </CardTitle>
        <ImportContacts max={MAX_CONTACT_IMPORT} />
      </Card>
    </div>
  );
}
