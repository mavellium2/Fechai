import type { ProviderKey } from "@/modules/ai/types";
import type { DailyUsage, ProviderUsage } from "@/modules/ai/usage";
import { InfoHint } from "@/components/ui/info-hint";
import { MeterChart } from "@/components/charts/MeterChart";
import { formatTokens, formatUsd } from "@/lib/format";
import type { AiCosts } from "@/modules/admin/ai-cost";
import { ClientCosts } from "./ClientCosts";
import { DailyUsageChart } from "./DailyUsageChart";
import { PROVIDER_LABEL } from "./provider-labels";

/**
 * Por que este provedor não mostra % de cota. Era um parágrafo dentro de cada
 * card — quatro cards, quatro blocos de texto cinza para dizer o que, na
 * prática, é "sem teto conhecido". Agora o rótulo é curto e o porquê vive na
 * bolinha, para quem estiver investigando.
 */
function NoQuotaNote({ reason }: { reason: NonNullable<ProviderUsage["noQuotaReason"]> }) {
  const [label, detail] =
    reason === "not_supported"
      ? [
          "O provedor não informa a cota",
          "A API do Gemini não informa limite nem uso sem uma integração separada de conta de serviço do Google Cloud.",
        ]
      : reason === "no_admin_key"
        ? [
            "Cota não disponível aqui",
            "O provedor só devolve a cota do plano com uma chave de administração separada da usada aqui, que esta versão não configura.",
          ]
        : ["A cota aparece depois da próxima chamada", "A cota é lida do cabeçalho da última resposta — ainda não houve uma."];

  return (
    <p className="mt-2 flex items-center gap-1.5 text-sm text-white/60">
      {label}
      <InfoHint label={label}>{detail}</InfoHint>
    </p>
  );
}

/**
 * Saldo, uso por dia, gasto por cliente e uso por provedor. Três tratamentos de cota, um por dado
 * disponível (ver `src/modules/ai/usage.ts` para a razão de cada um):
 *
 * - **Groq**: teto real (headers de rate-limit) → medidor com %.
 * - **Gemini**: nenhum teto identificável → aviso, nunca um número inventado.
 * - **OpenAI/xAI**: uso capturado (tokens), sem % — precisa de credencial
 *   admin/management extra pra ter teto, fora do escopo desta entrega.
 */
export function UsagePanel({
  providers,
  daily,
  historicalEstimateTokens,
  keyConfigured,
  customLabel,
  balances,
  costs,
}: {
  providers: ProviderUsage[];
  daily: DailyUsage[];
  historicalEstimateTokens: number;
  keyConfigured: Record<ProviderKey, boolean>;
  /** Nome dos serviços cadastrados no painel; nulo quando não há nenhum. */
  customLabel: string | null;
  /** Cartões de saldo, já prontos: cada um consulta o serviço por conta própria. */
  balances: React.ReactNode[];
  costs: AiCosts;
}) {
  const labels: Record<string, string> = { ...PROVIDER_LABEL, custom: customLabel ?? PROVIDER_LABEL.custom };
  const today = providers.reduce((sum, p) => sum + p.tokensToday, 0);
  const month = providers.reduce((sum, p) => sum + p.tokensLast30Days, 0);
  const ranked = providers
    .filter((p) => p.provider !== "custom" || customLabel || p.tokensLast30Days > 0)
    .sort((a, b) => b.tokensLast30Days - a.tokensLast30Days);

  return (
    <div className="max-w-5xl space-y-8">
      <div className={`grid gap-4 ${balances.length > 0 ? "@2xl:grid-cols-3" : "@xl:grid-cols-2"}`}>
        {balances}
        <Total label="Tokens hoje" value={today} days={daily.slice(-1)} />
        <Total label="Tokens nos últimos 30 dias" value={month} days={daily} />
      </div>

      {month > 0 && (
        <section aria-labelledby="diario-titulo">
          <h3 id="diario-titulo" className="font-display text-lg font-semibold text-white">Uso por dia</h3>
          <p className="mb-6 mt-1 max-w-prose text-sm text-white/70">
            Tokens de todos os provedores. O dia vira às 21h, no horário de Brasília.
            {daily.some((day) => day.costEstimated) &&
              " Gastos com ≈ são uma estimativa pelos preços de hoje, sem o desconto de cache. O valor real costuma ser menor."}
          </p>
          <div className="rounded-surface border border-white/10 bg-white/5 p-4 @2xl:p-6">
            <DailyUsageChart days={daily} labels={labels} />
          </div>
        </section>
      )}

      <ClientCosts {...costs} />

      <section aria-labelledby="uso-titulo">
        <h3 id="uso-titulo" className="font-display text-lg font-semibold text-white">Uso por provedor</h3>
        <p className="mt-1 max-w-prose text-sm text-white/70">
          {month === 0 ? "Nenhuma chamada registrada nos últimos 30 dias." : "Do mais usado ao menos usado nos últimos 30 dias."}
        </p>
        <ul className="mt-4 divide-y divide-white/10 rounded-surface border border-white/10 bg-white/5">
          {ranked.map((p) => (
            <ProviderRow
              key={p.provider}
              usage={p}
              label={labels[p.provider]}
              share={month > 0 ? p.tokensLast30Days / month : 0}
              configured={p.provider === "custom" || keyConfigured[p.provider]}
            />
          ))}
        </ul>
      </section>

      {historicalEstimateTokens > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-white/60">
          Antes deste registro, cerca de {formatTokens(historicalEstimateTokens)} tokens (estimativa)
          <InfoHint label="estimativa histórica">
            Calculada pelo tamanho do histórico de mensagens, com 4 caracteres por token. Não separa por
            provedor, porque isso não era registrado.
          </InfoHint>
        </p>
      )}
    </div>
  );
}

function Total({ label, value, days }: { label: string; value: number; days: DailyUsage[] }) {
  const known = days.filter((day) => day.costMicros !== null);
  const cost = known.reduce((sum, day) => sum + (day.costMicros ?? 0), 0);
  return (
    <div className="rounded-surface border border-white/10 bg-white/5 p-4 @2xl:p-6">
      <p className="text-sm text-white/70">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-white">{formatTokens(value)}</p>
      {known.length > 0 && (
        <p className="mt-1 text-sm tabular-nums text-white/70">
          {known.some((day) => day.costEstimated) && "≈ "}{formatUsd(cost)} na DeepSeek
        </p>
      )}
    </div>
  );
}

function ProviderRow({ usage: p, label, share, configured }: { usage: ProviderUsage; label: string; share: number; configured: boolean }) {
  return (
    <li className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-medium text-white">
          {label}
          {!configured && <span className="ml-2 font-normal text-white/60">sem chave no servidor</span>}
        </p>
        <p className="text-sm tabular-nums text-white/70">
          <strong className="font-semibold text-white">{formatTokens(p.tokensLast30Days)}</strong> em 30 dias · {formatTokens(p.tokensToday)} hoje
        </p>
      </div>
      {/* O número acima já diz o valor; a barra só ajuda a comparar. */}
      {share > 0 && <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-ink/10 panel:bg-white/10">
        <div className="h-full rounded-full bg-iris panel:bg-[var(--chart-1)]" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>}
      {p.percentUsed !== null
        ? <div className="mt-3"><MeterChart value={p.percentUsed / 100} label="cota do minuto atual" /></div>
        : p.noQuotaReason && <NoQuotaNote reason={p.noQuotaReason} />}
    </li>
  );
}
