import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { getCrmOverview, requireCrmAccess, requireCrmSession } from "@/modules/crm/access";
import { readCrmLossCatalog } from "@/modules/crm/loss-reasons";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { funnelBoardEnabled, listFunnelStages } from "@/modules/opportunities/board";
import { notFound } from "next/navigation";
import { CrmLossCatalogForm, CrmStageList, StageFunnel, StageNameForm } from "./StageForms";

export const metadata: Metadata = { title: "Etapas do CRM" };

export default async function CrmStagesPage({ searchParams }: { searchParams: Promise<{ funil?: string }> }) {
  const tenantId = await requireCrmAccess();
  // Configurar etapas e motivos é de Dono e Admin (SEG-05).
  await requireCrmSession("crm:configurar");
  if (await funnelBoardEnabled(tenantId)) return <FunnelStages tenantId={tenantId} selected={(await searchParams).funil} />;
  const [pipeline, lossCatalog] = await Promise.all([getCrmOverview(), readCrmLossCatalog(tenantId)]);
  const stages = pipeline.stages.map((stage) => ({
    id: stage.id, name: stage.name, system: stage.kind !== null, acceptsArchive: stage.kind !== "lost", leadCount: stage._count.leads,
  }));

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        eyebrow="CRM"
        title="Configurar etapas"
        description={pipeline.name}
        actions={<ButtonLink href="/crm" variant="action"><ArrowLeft size={16} aria-hidden />Voltar ao CRM</ButtonLink>}
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className="p-4 sm:p-6">
          <CardTitle hint="A ordem aqui é a ordem das colunas no quadro. Etapas de sistema são usadas pela IA e pelos relatórios: dá para renomear e mudar a ordem, não arquivar.">
            Etapas do funil
          </CardTitle>
          <CrmStageList stages={stages} />
        </Card>
        <div className="space-y-5 xl:sticky xl:top-0">
          <Card className="p-4 sm:p-6">
            <CardTitle hint="Entra no fim do funil; depois ajuste a posição com as setas.">Nova etapa</CardTitle>
            <StageNameForm />
          </Card>
          {lossCatalog && <Card className="p-4 sm:p-6">
            <CardTitle>Motivos de perda</CardTitle>
            <CrmLossCatalogForm labels={lossCatalog.options.map(({ label }) => label)} revision={lossCatalog.revision} />
          </Card>}
        </div>
      </div>
    </div>
  );
}

/** Etapas de cada funil de oportunidades. Os motivos de parada são fixos nesse quadro. */
async function FunnelStages({ tenantId, selected }: { tenantId: string; selected?: string }) {
  const funnels = await listFunnelStages(tenantId);
  const funnel = funnels.find(({ key }) => key === selected) ?? funnels[0];
  if (!funnel) notFound();
  const stages = funnel.stages.map((stage) => ({
    id: stage.id, name: stage.name, system: Boolean(stage.systemKey) && !stage.systemKey!.startsWith("legacy:"),
    acceptsArchive: stage.outcome === "open", leadCount: stage._count.opportunities,
  }));

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader eyebrow="CRM" title="Configurar etapas" description={funnel.name}
        actions={<ButtonLink href={`/crm?funil=${funnel.key}`} variant="action"><ArrowLeft size={16} aria-hidden />Voltar ao CRM</ButtonLink>} />
      <FilterTabs accent="signal" label="Funis" active={funnel.key} options={funnels.map(({ key, name }) => ({ key, label: name }))}
        href={(key) => `/crm/etapas?funil=${key}`} />
      <StageFunnel key={funnel.key} value={funnel.key}>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <Card className="p-4 sm:p-6">
            <CardTitle hint="A ordem aqui é a ordem das colunas no quadro. Etapas de sistema são usadas pela IA e pela agenda: dá para renomear e mudar a ordem, não arquivar.">
              Etapas do funil
            </CardTitle>
            <CrmStageList stages={stages} />
          </Card>
          <Card className="p-4 sm:p-6">
            <CardTitle hint="Entra no fim do funil; depois ajuste a posição com as setas.">Nova etapa</CardTitle>
            <StageNameForm />
          </Card>
        </div>
      </StageFunnel>
    </div>
  );
}
