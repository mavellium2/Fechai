import { calendarDateLabel } from "@/lib/calendar-date";
import { dateTimeLabel, formatBRL, formatTokens, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TenantAccount } from "@/modules/admin/service";
import { usageCountedFrom, usageOfTenant } from "@/modules/ai/tenant-usage";
import { messagesByMonth, planChanges } from "@/modules/billing/account-history";
import { planOf } from "@/modules/billing/plans";
import { nextPrice, priceOn } from "@/modules/billing/price";
import { listPrices } from "@/modules/billing/price-service";
import { teamLimits } from "@/modules/billing/team-limits";
import { getUsageSummary } from "@/modules/billing/usage";
import { todayInBrazil } from "@/modules/client-profile/profile-view";
import { AccountPlan } from "./AccountPlan";
import { PriceTimeline } from "./PriceTimeline";

/** Plano e limites: quanto paga (e vai pagar), quanto usa e o que já mudou. */
export async function PlanPanel({ account }: { account: TenantAccount }) {
  const [rows, usage, limits, months, changes, ai, aiCountedFrom] = await Promise.all([
    listPrices(account.id), getUsageSummary(account.id), teamLimits(account.id), messagesByMonth(account.id, account.createdAt), planChanges(account.id),
    usageOfTenant(account.id), usageCountedFrom(),
  ]);
  const today = todayInBrazil();
  const source = { planKey: account.planKey, priceCentsOverride: account.priceCentsOverride, prices: rows };
  const current = priceOn(source, today);
  const next = nextPrice(source, today);
  const plan = planOf(account.planKey);
  const days = next ? Math.round((Date.parse(next.startsOn) - Date.parse(today)) / 86_400_000) : 0;
  const peak = Math.max(usage.limit, ...months.map((month) => month.used), 1);

  const tiles = [
    { label: "Plano", value: plan.name, detail: `tabela: ${formatBRL(plan.priceCents)}/mês` },
    { label: "Paga hoje", value: formatBRL(current.priceCents), detail: current.agreed ? `desde ${calendarDateLabel(current.agreed.startsOn)}` : current.negotiated ? "valor negociado" : "preço de tabela" },
    { label: "Próximo valor", value: next ? formatBRL(next.priceCents) : "Sem mudança", detail: next ? `em ${calendarDateLabel(next.startsOn)}, daqui a ${days} ${days === 1 ? "dia" : "dias"}` : "nenhum reajuste agendado" },
    { label: "Mensagens no mês", value: `${Math.round((usage.used / Math.max(usage.limit, 1)) * 100)}%`, detail: `${usage.used.toLocaleString("pt-BR")} de ${usage.limit.toLocaleString("pt-BR")}` },
    { label: "Custo de IA", value: ai.costMicros === null ? "Sem preço" : formatUsd(ai.costMicros), detail: `${formatTokens(ai.tokens)} tokens ${aiCountedFrom ? `desde ${calendarDateLabel(aiCountedFrom)}` : "em 30 dias"}` },
  ];
  const meters = [
    { label: "Mensagens da IA neste mês", used: usage.used, limit: usage.limit },
    { label: "Pessoas na equipe", ...limits.users },
    { label: "Unidades", ...limits.units },
    { label: "Números de WhatsApp", ...limits.whatsappNumbers },
  ];

  return (
    <div className="space-y-6">
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-control border border-white/10 bg-white/5 p-4">
            <dt className="text-xs text-white/55">{tile.label}</dt>
            <dd className="font-display mt-1 text-xl font-semibold text-white">{tile.value}</dd>
            <dd className="mt-1 text-xs text-white/55">{tile.detail}</dd>
          </div>
        ))}
      </dl>

      <PriceTimeline tenantId={account.id} rows={rows.map(({ id, priceCents, startsOn, note, createdByLabel }) => ({ id, priceCents, startsOn, note, createdByLabel }))}
        today={today} currentStartsOn={current.agreed?.startsOn ?? null}
        before={{ priceCents: priceOn({ ...source, prices: [] }, today).priceCents, label: account.priceCentsOverride != null ? "Valor negociado" : `Preço de tabela do ${plan.name}` }} />

      <section className="space-y-4 border-t border-white/10 pt-5">
        <h3 className="text-sm font-semibold text-white">Quanto usa do plano</h3>
        <ul className="grid gap-4 sm:grid-cols-2">
          {meters.map((meter) => {
            const share = meter.used / Math.max(meter.limit, 1);
            return (
              <li key={meter.label}>
                <p className="flex flex-wrap justify-between gap-x-3 text-sm">
                  <span className="text-white/85">{meter.label}</span>
                  <span className="tabular-nums text-white">{meter.used.toLocaleString("pt-BR")} de {meter.limit.toLocaleString("pt-BR")}</span>
                </p>
                <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-white/10">
                  <span className={cn("block h-full rounded-full", share >= 1 ? "bg-danger" : share >= 0.8 ? "bg-warn" : "bg-iris")} style={{ width: `${Math.min(share, 1) * 100}%` }} />
                </span>
                {share >= 0.8 && <p className="mt-1 text-xs text-white/70">{share >= 1 ? "No limite." : "Perto do limite."}</p>}
              </li>
            );
          })}
        </ul>
        {months.length > 1 && (
          <div>
            <h4 className="mb-2 text-xs text-white/55">Mensagens da IA por mês</h4>
            <ul className="space-y-1">
              {months.map((month) => (
                <li key={month.start.toISOString()} className="grid grid-cols-[5rem_minmax(0,1fr)_4rem] items-center gap-3 text-xs text-white/70">
                  <span>{month.start.toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", "")}</span>
                  <span aria-hidden className="h-2"><span className="block h-full rounded-full bg-iris" style={{ width: `${(month.used / peak) * 100}%` }} /></span>
                  <span className="text-right tabular-nums text-white">{month.used.toLocaleString("pt-BR")}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="border-t border-white/10 pt-5">
        <h3 className="mb-4 text-sm font-semibold text-white">Ajustar plano e limites</h3>
        <AccountPlan account={account} key={[account.planKey, account.messageLimitOverride, account.userLimitOverride, account.unitLimitOverride, account.whatsappNumberLimitOverride].join("|")} />
      </section>

      <section className="border-t border-white/10 pt-5">
        <h3 className="mb-3 text-sm font-semibold text-white">O que já mudou</h3>
        {changes.length ? (
          <ul className="space-y-2">
            {changes.map((change) => (
              <li key={change.id} className="flex flex-wrap justify-between gap-x-4 text-sm">
                <span className="min-w-0 break-words text-white/85">{change.label}{change.detail && <span className="text-white/60">: {change.detail}</span>}</span>
                <span className="text-xs text-white/55">{dateTimeLabel(change.at)}{change.by ? ` · ${change.by}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-white/60">Nenhuma mudança registrada.</p>}
      </section>
    </div>
  );
}
