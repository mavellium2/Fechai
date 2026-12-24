import Link from "next/link";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { GOAL_TYPE_LABEL, type GoalType } from "@/modules/campaigns/limits";
import { formatBRL } from "@/lib/format";
import type { CampaignCost } from "@/modules/campaigns/cost";
import type { CampaignView } from "@/modules/campaigns/view";

export type ListedCampaign = CampaignView & {
  numbers: { leads: number; scheduled: number; attended: number };
  cost: CampaignCost;
};

/**
 * Custo dos disparos da campanha: o total dela e, abaixo, o gasto do período
 * quando os dois diferem. Campanha sem disparo mostra um traço.
 */
function CostCell({ cost }: { cost: CampaignCost }) {
  if (!cost.broadcasts) return <span className="text-neutral panel:text-white/55">—</span>;
  return (
    <span className="block whitespace-nowrap">
      <span className="block">{formatBRL(cost.totalCents)}</span>
      {cost.periodCents !== cost.totalCents && (
        <span className="block text-sm text-neutral panel:text-white/60">Gasto no período: {formatBRL(cost.periodCents)}</span>
      )}
      {cost.withoutCost > 0 && <span className="block text-sm text-neutral panel:text-white/60">{withoutCostShort(cost.withoutCost)}</span>}
    </span>
  );
}

const withoutCostShort = (count: number) => `${count} ${count === 1 ? "disparo sem custo registrado" : "disparos sem custo registrado"}`;

/** Progresso da meta da linha, ou null sem meta. */
function goalProgress(campaign: ListedCampaign): { text: string; percent: number } | null {
  if (!campaign.goalValue || !campaign.goalType) return null;
  const reached =
    campaign.goalType === "agendamentos"
      ? campaign.numbers.scheduled
      : campaign.goalType === "comparecimentos"
        ? campaign.numbers.attended
        : campaign.numbers.leads;
  const percent = Math.round((reached / campaign.goalValue) * 100);
  return { text: `${reached}/${campaign.goalValue} ${GOAL_TYPE_LABEL[campaign.goalType as GoalType] ?? ""} (${percent}%)`, percent };
}

function GoalBar({ campaign }: { campaign: ListedCampaign }) {
  const goal = goalProgress(campaign);
  if (!goal) return <span className="text-neutral panel:text-white/55">Sem meta</span>;
  return (
    <span className="block min-w-32">
      <span className="block whitespace-nowrap text-sm">{goal.text}</span>
      <span className="mt-1 block h-1 overflow-hidden rounded-full bg-ink/10 panel:bg-white/10" aria-hidden>
        <span className="block h-full rounded-full bg-iris" style={{ width: `${Math.min(goal.percent, 100)}%` }} />
      </span>
    </span>
  );
}
import { CampaignStatusBadge } from "./CampaignStatusBadge";

/** Link do nome: o mesmo nos dois formatos da lista, com o foco do produto. */
const NAME_LINK =
  "font-display font-semibold text-ink underline-offset-4 hover:underline panel:text-white " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris focus-visible:ring-offset-2 " +
  "focus-visible:ring-offset-paper panel:focus-visible:ring-offset-ink rounded-control";

/**
 * A lista de campanhas, em dois formatos para a mesma informação:
 *
 * - **Telas largas (md+):** tabela — Nome, Objetivo (cortado em uma linha),
 *   Período e Situação.
 * - **Celular:** cartões empilhados, com o nome e a situação na primeira linha
 *   e o período numa linha de apoio. O cartão inteiro é o alvo do toque (o
 *   link do nome se estica sobre ele), com a altura de um dedo.
 *
 * Os dois existem no HTML e o CSS mostra um só; nunca há rolagem horizontal da
 * página. Componente de servidor: não tem estado, só apresenta.
 */
export function CampaignList({ campaigns }: { campaigns: ListedCampaign[] }) {
  return (
    <>
      <Card className="hidden md:block">
        <DataTable
          caption="Campanhas da conta"
          head={["Nome", "Situação", "Período", "Leads", "Agendados", "Compareceram", "Custo dos disparos", "Meta"]}
          headerAlign="left"
          columnAlign={["left", "left", "left", "left", "left", "left", "left", "left"]}
          rows={campaigns.map((campaign) => ({
            id: campaign.id,
            cells: [
              // `wrap-anywhere`: um nome sem espaços não pode alargar a tabela e empurrar as outras colunas.
              <Link key="nome" href={`/campanhas/${campaign.id}`} className={`${NAME_LINK} wrap-anywhere`}>
                {campaign.name}
              </Link>,
              <CampaignStatusBadge key="situacao" status={campaign.status} />,
              <span key="periodo" className="whitespace-nowrap">
                {campaign.period}
              </span>,
              String(campaign.numbers.leads),
              String(campaign.numbers.scheduled),
              String(campaign.numbers.attended),
              <CostCell key="custo" cost={campaign.cost} />,
              <GoalBar key="meta" campaign={campaign} />,
            ],
          }))}
        />
      </Card>

      <ul className="space-y-3 md:hidden">
        {campaigns.map((campaign) => (
          <li key={campaign.id}>
            <Card className="relative p-4 transition-colors hover:bg-ink/5 panel:hover:bg-white/10">
              <div className="flex items-start justify-between gap-3">
                {/* Link esticado: o `::before` cobre o cartão e leva o foco visível. */}
                <Link
                  href={`/campanhas/${campaign.id}`}
                  className={
                    "min-w-0 wrap-anywhere font-display text-base font-semibold text-ink panel:text-white " +
                    "before:absolute before:inset-0 before:rounded-surface focus-visible:outline-none " +
                    "focus-visible:before:ring-2 focus-visible:before:ring-iris"
                  }
                >
                  {campaign.name}
                </Link>
                <CampaignStatusBadge status={campaign.status} className="shrink-0" />
              </div>
              <p className="mt-2 text-sm text-neutral panel:text-white/60">{campaign.period}</p>
              <p className="mt-1 text-sm text-ink panel:text-white/85">
                {campaign.numbers.leads} leads · {campaign.numbers.scheduled} agendados · {campaign.numbers.attended} compareceram
              </p>
              {campaign.cost.broadcasts > 0 && (
                <p className="mt-1 text-sm text-ink panel:text-white/85">
                  Custo dos disparos: {formatBRL(campaign.cost.totalCents)}
                  {campaign.cost.periodCents !== campaign.cost.totalCents && (
                    <span className="block text-neutral panel:text-white/60">Gasto no período: {formatBRL(campaign.cost.periodCents)}</span>
                  )}
                  {campaign.cost.withoutCost > 0 && (
                    <span className="block text-neutral panel:text-white/60">{withoutCostShort(campaign.cost.withoutCost)}</span>
                  )}
                </p>
              )}
              {goalProgress(campaign) && (
                <div className="mt-2">
                  <GoalBar campaign={campaign} />
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
