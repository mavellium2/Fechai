import { Settings2 } from "lucide-react";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { crmBoardHref, type CrmSearchParams } from "@/modules/crm/board-filters";
import { crmBoardVersion } from "@/modules/crm/board-version";
import { countEscalatedWaits, readHandoffSla } from "@/modules/crm/handoff-sla";
import { getCrmLeadDetail, listCrmReminders, listCrmTags } from "@/modules/crm/lead-detail";
import { crmDurationLabel } from "@/modules/crm/sla";
import { NICHES } from "@/modules/client-profile/niches";
import { getFunnelBoard, latestStageName } from "@/modules/opportunities/board";
import { primaryOpportunity } from "@/modules/opportunities/follow";
import { CrmEscalationAlert } from "./CrmEscalationAlert";
import { CrmFiltersButton, CrmFiltersPanel, CrmFiltersProvider } from "./CrmFilters";
import { CrmGlobalSearch } from "./CrmGlobalSearch";
import { CrmLeadDetail } from "./CrmLeadDetail";
import { CrmReminders } from "./CrmReminders";
import { FunnelBoard } from "./FunnelBoard";
import { Term } from "@/components/vocabulary";

/** O CRM das contas com funis. A página já conferiu acesso e a chave da conta. */
export async function FunnelPage({ tenantId, params, readOnly, canConfigure, canAttend }: {
  tenantId: string; params: CrmSearchParams; readOnly: boolean; canConfigure: boolean; canAttend: boolean;
}) {
  const now = new Date();
  const board = await getFunnelBoard(params);
  // Depois do quadro: ele pode criar a oportunidade de um contato novo.
  const version = params.lead ? "" : await crmBoardVersion(tenantId);
  const [reminders, detail, boardTags, sla, escalated] = await Promise.all([
    listCrmReminders(tenantId, now),
    params.lead ? getCrmLeadDetail(String(params.lead), typeof params.antes === "string" ? params.antes : undefined) : null,
    params.lead ? [] : listCrmTags(tenantId),
    readHandoffSla(tenantId),
    countEscalatedWaits(tenantId),
  ]);
  const { funnel, funnels, columns, filters, searches, users, observedAt, onlyWaiting, entryStageId } = board;
  const primary = detail ? await primaryOpportunity(tenantId, detail.id) : null;
  const detailColumn = primary?.stage.name ?? (detail ? await latestStageName(tenantId, detail.id) : undefined);
  const settings = `/crm/etapas?funil=${funnel.key}`;

  return (
    <CrmFiltersProvider>
    <div className="flex w-full min-w-0 max-w-full flex-col gap-5 md:min-h-0 md:flex-1">
      <div className="shrink-0 space-y-4">
        <PageHeader eyebrow="crm" title="CRM" hint={<>Cada funil mostra um momento da pessoa com a <Term k="business" />. Quem para vai para Retomar depois, com data para o próximo contato.</>}
          actions={<div className="flex min-w-0 flex-nowrap items-center gap-2">
            <CrmGlobalSearch params={params} term={searches.global} />
            <CrmFiltersButton filters={filters} />
            {canConfigure && <ButtonLink href={settings} variant="action" size="icon" aria-label="Configurar etapas" title="Configurar etapas" className="size-10 xl:h-10 xl:w-auto xl:px-4"><Settings2 size={16} aria-hidden /><span className="hidden xl:inline">Configurar etapas</span></ButtonLink>}
          </div>}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FilterTabs accent="signal" label="Funis" active={funnel.key} options={funnels.map(({ key, name }) => ({ key, label: name }))}
            href={(key) => crmBoardHref(params, { funil: key, etapa: null, lead: null, antes: null })} />
          <FilterTabs accent="signal" label="Quem aparece" active={onlyWaiting ? "aguardando" : "todos"}
            options={[{ key: "todos", label: "Todos" }, { key: "aguardando", label: "Aguardando a equipe" }]}
            href={(key) => crmBoardHref(params, { atendimento: key === "aguardando" ? key : null, lead: null, antes: null })} />
        </div>
        {escalated > 0 && (
          <CrmEscalationAlert count={escalated}>
            {escalated === 1 ? "Uma pessoa passou" : `${escalated} pessoas passaram`} de {crmDurationLabel(sla.escalateMinutes)} aguardando
            a equipe. <Link href="/conversas/fila" className="underline">Abrir a Fila de atendimento</Link>.
          </CrmEscalationAlert>
        )}
        <CrmReminders reminders={reminders} params={params} />
        <CrmFiltersPanel key={funnel.key} filters={filters} stages={funnel.stages} tags={detail?.tags ?? boardTags} users={users}
          keep={{ funil: funnel.key, ...(onlyWaiting ? { atendimento: "aguardando" } : {}) }} />
        {filters.invalidRange && <p role="alert" className="text-sm text-danger">A data inicial precisa ser anterior ou igual à final.</p>}
      </div>
      {columns.length > 0 ? (
        <FunnelBoard key={funnel.key} funnel={{ key: funnel.key, name: funnel.name, stages: funnel.stages }}
          funnels={funnels.map(({ key, name }) => ({ key, name }))} columns={columns} params={params} searches={searches}
          version={version} now={observedAt} sla={{ alertMinutes: sla.alertMinutes, escalateMinutes: sla.escalateMinutes }}
          interests={NICHES.odontologia.specialties.map(({ value, label }) => ({ value, label }))}
          entryStageId={entryStageId} readOnly={readOnly} canAttend={canAttend} />
      ) : (
        <Card><EmptyState title="Nenhuma etapa para exibir" description="Escolha uma etapa ativa para consultar os contatos." action={<ButtonLink href="/crm" variant="cta" className="text-ink">Limpar filtros</ButtonLink>} /></Card>
      )}
      {detail && <CrmLeadDetail key={detail.id} lead={detail} params={params} now={now} readOnly={readOnly} stageLabel={detailColumn ?? "Fora dos funis"} />}
    </div>
    </CrmFiltersProvider>
  );
}
