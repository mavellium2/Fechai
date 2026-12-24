import { Card } from "@/components/ui/card";
import { CostPeriodSelect } from "@/components/costs/CostPeriodSelect";
import { formatBRL } from "@/lib/format";
import type { BroadcastPage } from "@/modules/broadcasts/queries";

/** Total do filtro inteiro (todas as páginas) com o período escolhido ao lado. */
export function CostSummary({
  data,
  period,
}: {
  data: BroadcastPage;
  period: { periodo?: string; de?: string; ate?: string };
}) {
  const { costTotal } = data;
  return (
    <Card className="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
      <div className="min-w-0">
        <p className="text-xs text-white/60">
          Custo dos disparos · <span className="text-white/80">{data.period.label}</span>
        </p>
        <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-white">
          {formatBRL(costTotal.totalCents)}
        </p>
        <p className="mt-1 text-xs text-white/60">Estimado pela tabela de preços da Meta</p>
        {costTotal.testCents > 0 && (
          <p className="text-xs text-white/60">
            Inclui {formatBRL(costTotal.testCents)} de testes
          </p>
        )}
        {costTotal.withoutCost > 0 && (
          <p className="mt-1 text-xs text-warn">
            {costTotal.withoutCost}{" "}
            {costTotal.withoutCost === 1 ? "disparo sem custo registrado não entra" : "disparos sem custo registrado não entram"}{" "}
            na soma
          </p>
        )}
      </div>
      <CostPeriodSelect value={data.period.key} de={period.de} ate={period.ate} />
    </Card>
  );
}
