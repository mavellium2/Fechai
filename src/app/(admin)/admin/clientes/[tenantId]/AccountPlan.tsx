"use client";

import { useState, useTransition } from "react";
import type { PlanKey } from "@prisma/client";
import { PLANS, planOf } from "@/modules/billing/plans";
import type { TenantAccount } from "@/modules/admin/service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { TeamLimitsSection } from "../TeamLimitsSection";
import { setTenantPriceOverride, setTenantTrial, setTenantUsageLimit, changePlan } from "../../../actions";

/** Centavos → "199,00" para o campo de edição. */
function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/**
 * "199", "199,90" ou "1.234,56" → centavos. `null` = inválido (o chamador
 * mostra o erro). Zero é válido: conta cortesia existe.
 */
function inputToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

/** Plano, cota, limites, preço e teste da conta. Quem usa passa `key` com os valores gravados, para os campos voltarem a eles. */
export function AccountPlan({ account: t }: { account: TenantAccount }) {
  const [pending, start] = useTransition();
  const [plan, setPlan] = useState<PlanKey>(t.planKey);
  const [limitInput, setLimitInput] = useState<string>(
    String(t.messageLimitOverride ?? planOf(t.planKey).messagesPerMonth),
  );
  const planDirty = plan !== t.planKey;
  // Em reais com vírgula, como o admin digita. A conversão para centavos é na
  // hora de salvar — guardar centavos aqui obrigaria a formatar a cada tecla.
  const [priceInput, setPriceInput] = useState<string>(() =>
    centsToInput(t.priceCentsOverride ?? planOf(t.planKey).priceCents),
  );

  const planDefault = planOf(t.planKey).messagesPerMonth;
  const limitValue = Math.trunc(Number(limitInput));
  const limitInvalid = !Number.isInteger(limitValue) || limitValue < 0;
  const limitDirty = limitInvalid || limitValue !== (t.messageLimitOverride ?? planDefault);

  const trialUntil = t.trialEndsAt ? new Date(t.trialEndsAt) : null;
  const trialActive = Boolean(trialUntil && trialUntil > new Date());
  const trialDaysLeft = trialActive
    ? Math.ceil((trialUntil!.getTime() - new Date().getTime()) / 86_400_000)
    : 0;

  const planPriceCents = planOf(t.planKey).priceCents;
  const priceCents = inputToCents(priceInput);
  const priceInvalid = priceCents === null;
  const priceDirty = priceInvalid || priceCents !== (t.priceCentsOverride ?? planPriceCents);

  function savePrice() {
    if (priceCents === null) return;
    // Igual ao preço de tabela não vira override — volta a seguir o plano,
    // e assim um reajuste futuro do plano alcança a conta sozinho.
    start(() => setTenantPriceOverride(t.id, priceCents === planPriceCents ? null : priceCents));
  }

  function saveLimits() {
    if (limitInvalid) return;
    // Valor igual ao padrão do plano não precisa virar override — volta a seguir o plano.
    start(() => setTenantUsageLimit(t.id, limitValue === planDefault ? null : limitValue));
  }
  const planIsTrial = planOf(t.planKey).trialDays != null;

  return (
    <div className="space-y-6 [&>section:first-child]:border-t-0 [&>section:first-child]:pt-0">
      {/*
        Antes o `onChange` do select gravava direto. Além de não ter
        confirmação, no teclado isso troca o plano do cliente a cada seta:
        o navegador dispara `change` em cada opção percorrida. Agora a
        troca só vai ao servidor quando o admin confirma.
      */}
      <section>
        <label
          htmlFor={`${t.id}-plano`}
          className="block text-sm font-medium text-white/85"
        >
          Plano
        </label>
        <p className="mt-1 text-sm text-white/50">
          Define a cota padrão e o que o cliente pode usar.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select
            id={`${t.id}-plano`}
            size="sm"
            value={plan}
            disabled={pending}
            onChange={(e) => setPlan(e.target.value as PlanKey)}
            className="w-40"
          >
            {PLANS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </Select>

          {planDirty && (
            <>
              <Button
                size="sm"
                loading={pending}
                loadingLabel="Salvando plano"
                onClick={() => start(() => changePlan(t.id, plan))}
              >
                Salvar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setPlan(t.planKey)}
              >
                Desfazer
              </Button>
            </>
          )}
        </div>
      </section>

      <section className="border-t border-white/10 pt-5">
        <label
          htmlFor={`${t.id}-mensagens`}
          className="block text-sm font-medium text-white/85"
        >
          Cota de mensagens
        </label>
        <p className="mt-1 text-sm text-white/50">
          Respostas da IA por mês. O padrão do plano {planOf(t.planKey).name} é{" "}
          {planDefault.toLocaleString("pt-BR")}.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            id={`${t.id}-mensagens`}
            type="number"
            min={0}
            step={1}
            value={limitInput}
            disabled={pending}
            aria-invalid={limitInvalid || undefined}
            onChange={(e) => setLimitInput(e.target.value)}
            className="w-28 rounded-control border border-white/10 bg-white/5 px-2 py-1.5 font-mono text-xs text-white focus:border-iris focus:outline-none focus-visible:ring-2 focus-visible:ring-iris aria-invalid:border-danger"
          />
          <span className="font-mono text-micro uppercase tracking-wide text-white/55">
            msg/mês
          </span>

          {limitDirty && (
            <>
              <Button
                size="sm"
                loading={pending}
                loadingLabel="Salvando cota"
                disabled={limitInvalid}
                onClick={saveLimits}
              >
                Salvar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setLimitInput(String(t.messageLimitOverride ?? planDefault))}
              >
                Desfazer
              </Button>
            </>
          )}
        </div>

        {limitInvalid && (
          <p role="alert" className="mt-2 text-sm text-danger">
            Informe um número inteiro de 0 para cima.
          </p>
        )}

        {t.messageLimitOverride != null && !limitDirty && (
          <button
            type="button"
            disabled={pending}
            onClick={() => start(() => setTenantUsageLimit(t.id, null))}
            className="mt-2 font-mono text-micro uppercase tracking-wide text-white/55 underline underline-offset-2 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
          >
            restaurar padrão do plano
          </button>
        )}
      </section>

      <TeamLimitsSection
        tenantId={t.id}
        planKey={t.planKey}
        overrides={{
          userLimitOverride: t.userLimitOverride,
          unitLimitOverride: t.unitLimitOverride,
          whatsappNumberLimitOverride: t.whatsappNumberLimitOverride,
        }}
      />

      {/* Preço cobrado: override só do VALOR. Serve para desconto
          negociado ou cortesia sem ter de mexer no plano (que mudaria a
          cota junto). Só afeta o "Investido"/ROI de /relatorios. */}
      <section className="border-t border-white/10 pt-5">
        <label
          htmlFor={`${t.id}-preco`}
          className="font-mono text-micro uppercase tracking-wide text-white/55"
        >
          Preço cobrado
        </label>
        <p className="mt-1 text-sm text-white/50">
          O que este cliente paga por mês. O padrão do plano{" "}
          {planOf(t.planKey).name} é {planOf(t.planKey).priceLabel}. Muda só o
          relatório financeiro do cliente — a cota continua vindo do plano.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-mono text-micro uppercase tracking-wide text-white/55">
            R$
          </span>
          <input
            id={`${t.id}-preco`}
            type="text"
            inputMode="decimal"
            value={priceInput}
            disabled={pending}
            aria-invalid={priceInvalid || undefined}
            onChange={(e) => setPriceInput(e.target.value)}
            className="w-28 rounded-control border border-white/10 bg-white/5 px-2 py-1.5 font-mono text-xs text-white focus:border-iris focus:outline-none focus-visible:ring-2 focus-visible:ring-iris aria-invalid:border-danger"
          />
          <span className="font-mono text-micro uppercase tracking-wide text-white/55">
            /mês
          </span>

          {priceDirty && (
            <>
              <Button
                size="sm"
                loading={pending}
                loadingLabel="Salvando preço"
                disabled={priceInvalid}
                onClick={savePrice}
              >
                Salvar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() =>
                  setPriceInput(centsToInput(t.priceCentsOverride ?? planPriceCents))
                }
              >
                Desfazer
              </Button>
            </>
          )}
        </div>

        {priceInvalid && (
          <p role="alert" className="mt-2 text-sm text-danger">
            Informe um valor como 199 ou 149,90.
          </p>
        )}

        {t.priceCentsOverride != null && !priceDirty && (
          <button
            type="button"
            disabled={pending}
            onClick={() => start(() => setTenantPriceOverride(t.id, null))}
            className="mt-2 font-mono text-micro uppercase tracking-wide text-white/55 underline underline-offset-2 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
          >
            restaurar preço do plano
          </button>
        )}
      </section>

      {/* Período de teste: só faz sentido em plano de teste (grátis). Passada
          a data, a IA para e o cliente só volta assinando. */}
      {planIsTrial && (
        <section className="border-t border-white/10 pt-5">
          <p className="text-sm font-medium text-white/85">Período de teste</p>
          <p className="mt-1 text-sm text-white/50">
            {trialActive
              ? "Enquanto durar, a IA responde dentro da cota. Encerrado, ela cala até o cliente assinar."
              : "A IA está calada neste cliente. Dar mais dias devolve o atendimento automático."}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {trialActive ? (
              <>
                <Badge tone="signal">
                  termina em {trialDaysLeft} dia{trialDaysLeft === 1 ? "" : "s"}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => start(() => setTenantTrial(t.id, null))}
                >
                  Encerrar agora
                </Button>
              </>
            ) : (
              <>
                <Badge tone="danger">teste encerrado</Badge>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => start(() => setTenantTrial(t.id, 7))}
                >
                  Dar +7 dias
                </Button>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
