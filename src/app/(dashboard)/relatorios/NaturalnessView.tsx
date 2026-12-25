import { HorizontalBars } from "@/components/charts/HorizontalBars";
import { Card, CardTitle } from "@/components/ui/card";
import { loadNaturalness, NATURALNESS_SIGNALS, type NaturalnessSignal } from "@/modules/reports/naturalness";
import type { ReportRange } from "@/modules/reports/service";
import type { UnitScope } from "@/modules/units/units";

/** Naturalidade das respostas do agente. Some quando ele não respondeu no período. */
export async function NaturalnessView({ tenantId, range, units }: { tenantId: string; range: ReportRange; units: UnitScope | null }) {
  const data = await loadNaturalness(tenantId, range, units);
  if (!data) return null;
  const points = (Object.keys(NATURALNESS_SIGNALS) as NaturalnessSignal[])
    .map((key) => ({ key, label: NATURALNESS_SIGNALS[key], value: data.signals[key] }))
    .filter((point) => point.value)
    .sort((a, b) => b.value - a.value);
  return (
    <Card>
      <CardTitle hint="Respostas do agente sem menu numerado, com no máximo uma pergunta, curtas e sem frase repetida na mesma conversa. É uma leitura automática do texto, não uma nota de qualidade.">
        Naturalidade das conversas
      </CardTitle>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <p className="font-display text-3xl font-bold tabular-nums">{Math.round(100 * data.natural / data.replies)}%</p>
          <p className="mb-4 text-sm">{data.natural} de {data.replies} respostas do agente sem sinal de conversa robótica.</p>
          <p className="text-sm">
            Em {data.misunderstood} de {data.conversations} conversas, o contato disse que não foi entendido ou perguntou se era um robô.
          </p>
          {data.partial && <p className="mt-2 text-sm text-muted">Período com muitas mensagens: a conta usa as mais recentes.</p>}
        </div>
        <div>
          <h3 className="mb-3 font-semibold">O que soou robótico</h3>
          <HorizontalBars points={points} empty="Nenhum sinal encontrado no período." />
        </div>
      </div>
    </Card>
  );
}
