import Link from "next/link";
import { Megaphone } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageHeader } from "@/components/ui/page-header";
import type { CostPeriod } from "@/modules/broadcasts/cost-period";
import type { CampaignCostSummary as CostSummary } from "@/modules/campaigns/cost";
import type { CampaignStatusFilter } from "@/modules/campaigns/status";
import { CampaignList, type ListedCampaign } from "./CampaignList";
import { EMPTY_FILTER, FILTER_LABEL, FILTER_ORDER } from "./labels";
import { NewCampaignButton } from "./NewCampaignButton";
import { CampaignGuideButton, CampaignIntro } from "./CampaignGuide";
import { CampaignCostSummary } from "./CampaignCostSummary";
import { Term } from "@/components/vocabulary";

export type RunningCampaign = { id: string; name: string; until: string | null; specialRules: boolean };

/**
 * A tela `/campanhas` já com os dados na mão: cabeçalho, abas por situação e a
 * lista (ou o estado vazio certo). Quem busca os dados e confere a sessão é a
 * `page.tsx`; aqui só se apresenta — o que mantém a página fina e esta parte
 * testável com dados de mentira.
 *
 * Os quatro estados da tela: carregando é o `loading.tsx` ao lado, erro é o
 * `error.tsx` do painel, e vazio e preenchido são daqui.
 */
export function CampaignsOverview({
  campaigns,
  running,
  status,
  period,
  de,
  ate,
  summary,
  canEdit,
}: {
  campaigns: ListedCampaign[];
  running: RunningCampaign[];
  status: CampaignStatusFilter;
  period: CostPeriod;
  de?: string;
  ate?: string;
  summary: CostSummary;
  canEdit: boolean;
}) {
  // As abas mantêm o período escolhido (`periodo`, `de`, `ate`).
  const query = (next: CampaignStatusFilter) => {
    const params = new URLSearchParams();
    if (next !== "all") params.set("status", next);
    if (period.key !== "this_month") params.set("periodo", period.key);
    if (period.key === "custom" && de && ate) {
      params.set("de", de);
      params.set("ate", ate);
    }
    return params.size ? `/campanhas?${params}` : "/campanhas";
  };
  const special = running.filter((campaign) => campaign.specialRules);
  // Lista vazia sem nenhum filtro: a conta ainda não tem campanha.
  const allTime = period.from === null && period.toExcl === null;
  const noneYet = campaigns.length === 0 && status === "all" && allTime;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="campanhas"
        title="Campanhas"
        hint={<>Cada ação de marketing da <Term k="business" />, com período e resultado.</>}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CampaignGuideButton />
            {canEdit && <NewCampaignButton />}
          </div>
        }
      />

      <CampaignIntro />

      {special.length > 0 && (
        <Alert tone="warn" title="Regra especial em vigor">
          {special.length === 1 ? "A campanha " : "As campanhas "}
          {special.map((campaign, index) => (
            <span key={campaign.id}>
              {index > 0 && (index === special.length - 1 ? " e " : ", ")}
              <Link href={`/campanhas/${campaign.id}?aba=regras`} className="font-medium underline underline-offset-4">
                {campaign.name}
              </Link>
            </span>
          ))}{" "}
          {special.length === 1 ? "muda" : "mudam"} o atendimento do agente para os leads delas (datas, horários, lembretes ou instruções).
        </Alert>
      )}

      {running.length > 0 && (
        <section aria-labelledby="ativas-agora" className="space-y-2">
          <h2 id="ativas-agora" className="font-display text-base font-semibold text-ink panel:text-white">
            Ativas agora
          </h2>
          <ul className="flex flex-wrap gap-2">
            {running.map((campaign) => (
              <li key={campaign.id}>
                <Link
                  href={`/campanhas/${campaign.id}`}
                  className={
                    "inline-flex min-h-11 items-center gap-2 rounded-full border border-iris/30 bg-iris/10 px-3 text-sm text-ink " +
                    "hover:bg-iris/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris panel:text-white sm:min-h-0 sm:py-1"
                  }
                >
                  {campaign.name}
                  {campaign.until && <span className="text-neutral panel:text-white/60">até {campaign.until}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <FilterTabs
        label="Filtrar campanhas por situação"
        options={FILTER_ORDER.map((key) => ({ key, label: FILTER_LABEL[key] }))}
        active={status}
        href={(key) => query(key as CampaignStatusFilter)}
      />
      <CampaignCostSummary summary={summary} period={period} de={de} ate={ate} showArchived={status === "all"} />

      {noneYet ? (
        <Card>
          <EmptyState
            icon={Megaphone}
            title="Nenhuma campanha ainda"
            description={
              canEdit
                ? "Crie uma campanha para juntar anúncios, mensagens e resultados num lugar só."
                : "Quando alguém com permissão criar uma campanha, ela aparece aqui."
            }
            action={canEdit ? <NewCampaignButton /> : undefined}
          />
        </Card>
      ) : campaigns.length === 0 ? (
        <Card>
          <EmptyState
            icon={Megaphone}
            title={allTime ? EMPTY_FILTER[status].title : `${EMPTY_FILTER[status].title} em ${period.label.toLowerCase()}`}
            description={allTime ? EMPTY_FILTER[status].description : "Escolha outro período para ver campanhas mais antigas."}
            action={
              status === "all" ? (
                <ButtonLink href="/campanhas?status=archived" variant="outline">
                  Ver arquivadas
                </ButtonLink>
              ) : (
                <ButtonLink href="/campanhas" variant="outline">
                  Ver todas
                </ButtonLink>
              )
            }
          />
        </Card>
      ) : (
        <CampaignList campaigns={campaigns} />
      )}
    </div>
  );
}
