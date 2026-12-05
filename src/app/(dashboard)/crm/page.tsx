import type { Metadata } from "next";
import { Settings2 } from "lucide-react";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireCrmAccess, requireCrmSession } from "@/modules/crm/access";
import { sessionCan } from "@/lib/permissions";
import { getCrmBoard } from "@/modules/crm/board";
import { validCrmId, type CrmSearchParams } from "@/modules/crm/board-filters";
import { crmBoardVersion } from "@/modules/crm/board-version";
import { getCrmLeadDetail, listCrmReminders, listCrmTags } from "@/modules/crm/lead-detail";
import { readCrmLossCatalog } from "@/modules/crm/loss-reasons";
import { countEscalatedWaits, readHandoffSla } from "@/modules/crm/handoff-sla";
import { crmDurationLabel } from "@/modules/crm/sla";
import { funnelBoardEnabled } from "@/modules/opportunities/board";
import { CrmBoard } from "./CrmBoard";
import { CrmEscalationAlert } from "./CrmEscalationAlert";
import { CrmFiltersButton, CrmFiltersPanel, CrmFiltersProvider } from "./CrmFilters";
import { CrmGlobalSearch } from "./CrmGlobalSearch";
import { CrmLeadDetail } from "./CrmLeadDetail";
import { CrmReminders } from "./CrmReminders";
import { FunnelPage } from "./FunnelPage";
import { CrmShortcutsHelp } from "./CrmShortcutsHelp";

export const metadata: Metadata = { title: "CRM" };

export default async function CrmPage({ searchParams }: { searchParams: Promise<CrmSearchParams> }) {
  const params = await searchParams;
  const tenantId = await requireCrmAccess();
  // SEG-05: quem só vê o CRM (Visualizador) tem o quadro e a ficha sem controles de escrita.
  const { user } = await requireCrmSession();
  const readOnly = !sessionCan(user, "crm:operar");
  const canConfigure = sessionCan(user, "crm:configurar");
  if (params.lead !== undefined && !validCrmId(params.lead)) notFound();
  if (params.antes !== undefined && (!params.lead || !validCrmId(params.antes))) notFound();
  // Conta com a chave ligada usa o quadro com funis.
  if (await funnelBoardEnabled(tenantId)) {
    return <FunnelPage tenantId={tenantId} params={params} readOnly={readOnly} canConfigure={canConfigure} canAttend={sessionCan(user, "conversas:atender")} />;
  }
  const now = new Date();
  const version = params.lead ? "" : await crmBoardVersion(tenantId);
  const [board, reminders, detail, boardTags, lossCatalog, sla, escalated] = await Promise.all([
    getCrmBoard(params), listCrmReminders(tenantId, now),
    params.lead ? getCrmLeadDetail(params.lead, params.antes) : null,
    params.lead ? [] : listCrmTags(tenantId),
    readCrmLossCatalog(tenantId),
    readHandoffSla(tenantId),
    countEscalatedWaits(tenantId),
  ]);
  const { pipeline, filters, searches, columns, users, observedAt } = board;

  return (
    <CrmFiltersProvider>
    <div className="flex w-full min-w-0 max-w-full flex-col gap-5 md:min-h-0 md:flex-1">
      <div className="shrink-0 space-y-5">
      <PageHeader eyebrow="crm" title="CRM" hint="Acompanhe cada lead do primeiro contato ao fechamento, veja quem está aguardando a equipe e assuma o atendimento."
        actions={<div className="flex min-w-0 flex-nowrap items-center gap-2">
          <CrmGlobalSearch params={params} term={searches.global} />
          <CrmFiltersButton filters={filters} />
          {canConfigure && <ButtonLink href="/crm/etapas" variant="action" size="icon" aria-label="Configurar etapas" title="Configurar etapas" className="size-10 xl:h-10 xl:w-auto xl:px-4"><Settings2 size={16} aria-hidden /><span className="hidden xl:inline">Configurar etapas</span></ButtonLink>}
          <CrmShortcutsHelp readOnly={readOnly} />
        </div>}
      />
      {/* Escalonamento no painel (CRM-10): esperas que passaram do 2º prazo e seguem sem ninguém. */}
      {escalated > 0 && (
        <CrmEscalationAlert count={escalated}>
          {escalated === 1 ? "Um lead passou" : `${escalated} leads passaram`} de {crmDurationLabel(sla.escalateMinutes)} aguardando
          a equipe e {escalated === 1 ? "segue sem ninguém. Ele está" : "seguem sem ninguém. Eles estão"} na coluna Aguardando humano.
        </CrmEscalationAlert>
      )}

      <CrmReminders reminders={reminders} params={params} />
      <CrmFiltersPanel filters={filters} stages={pipeline.stages} tags={detail?.tags ?? boardTags} users={users} />
      {filters.invalidRange && <p role="alert" className="text-sm text-danger">A data inicial precisa ser anterior ou igual à final.</p>}
      </div>
      {columns.length > 0 ? <CrmBoard columns={columns} stages={pipeline.stages} lossReasons={lossCatalog?.options ?? []} params={params} searches={searches} version={version} now={observedAt}
        sla={{ alertMinutes: sla.alertMinutes, escalateMinutes: sla.escalateMinutes }} readOnly={readOnly} /> : (
        <Card><EmptyState title="Nenhuma etapa para exibir" description="Escolha uma etapa ativa para consultar os leads." action={<ButtonLink href="/crm" variant="cta" className="text-ink">Limpar filtros</ButtonLink>} /></Card>
      )}
      {detail && <CrmLeadDetail key={detail.id} lead={detail} params={params} now={now} readOnly={readOnly} />}
    </div>
    </CrmFiltersProvider>
  );
}
