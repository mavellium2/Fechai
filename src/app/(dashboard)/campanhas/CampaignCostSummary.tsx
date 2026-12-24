import { CostPeriodSelect } from "@/components/costs/CostPeriodSelect";
import { Card } from "@/components/ui/card";
import { formatBRL } from "@/lib/format";
import type { CampaignCostSummary as Summary } from "@/modules/campaigns/cost";
import type { CostPeriod } from "@/modules/broadcasts/cost-period";

/** "3 disparos sem custo registrado não entram na soma". */
export function withoutCostText(count: number): string {
  return count === 1 ? "1 disparo sem custo registrado não entra na soma" : `${count} disparos sem custo registrado não entram na soma`;
}

/**
 * Topo da lista: quanto os disparos das campanhas custaram no período. O
 * período escolhido fica ao lado do valor, porque "Este mês" é o padrão e tira
 * campanhas antigas da primeira visão.
 */
export function CampaignCostSummary({
  summary,
  period,
  de,
  ate,
  showArchived,
}: {
  summary: Summary;
  period: CostPeriod;
  de?: string;
  ate?: string;
  showArchived: boolean;
}) {
  return (
    <Card className="space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-neutral panel:text-white/60">Custo das campanhas</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2 font-display text-2xl font-semibold text-ink panel:text-white">
            {formatBRL(summary.totalCents)}
            <span className="font-sans text-sm font-normal text-neutral panel:text-white/60">{period.label}</span>
          </p>
        </div>
        <CostPeriodSelect value={period.key} de={de} ate={ate} />
      </div>
      <div className="space-y-1 text-sm text-neutral panel:text-white/60">
        <p>Estimado pela tabela de preços da Meta. Não inclui o gasto com anúncios.</p>
        {showArchived && summary.archivedCents > 0 && <p>Inclui {formatBRL(summary.archivedCents)} de campanhas arquivadas.</p>}
        {summary.withoutCost > 0 && <p>{withoutCostText(summary.withoutCost)}</p>}
      </div>
    </Card>
  );
}
