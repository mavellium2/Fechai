import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { SectionNav } from "@/components/ui/section-nav";
import { requirePagePermission } from "@/lib/session";
import { memberUnitScope } from "@/modules/units/units";
import { NewContactForm } from "./NewContactForm";

export const metadata: Metadata = { title: "Novo contato" };

/** Cadastro manual no mesmo molde do perfil; ao salvar, a pessoa já fica no perfil do contato. */
export default async function NovoContatoPage() {
  const { tenantId, member } = await requirePagePermission("conversas:atender");
  const scope = await memberUnitScope(tenantId, member);
  // O cadastro manual é da unidade principal (mesma regra de `addContact`).
  if (scope?.ids && !scope.ids.includes(scope.primaryId)) notFound();

  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-5">
      <PageHeader
        eyebrow="contatos"
        title="Contato"
        actions={<ButtonLink variant="ghost" size="sm" href="/contatos"><ArrowLeft size={14} aria-hidden />Todos os contatos</ButtonLink>}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
        <SectionNav label="Seções do contato" current="perfil" groups={[{ label: "Contato", items: [{ key: "perfil", href: "/contatos/novo", label: "Perfil", icon: "profile" }] }]} />
        <Card className="settings-surface min-w-0 p-5 lg:p-6">
          <CardTitle hint="Nome e telefone são obrigatórios. O resto você pode completar depois no perfil.">Informações do novo contato</CardTitle>
          <NewContactForm />
        </Card>
      </div>
    </div>
  );
}
