import { TriangleAlert } from "lucide-react";
import { getDeepSeekBalance, type AccountBalance, type BalanceAmount } from "@/modules/ai/balance";
import type { SafeCredential } from "@/modules/ai/credentials";

/** Cartão com o saldo da conta. Consulta na hora, por isso entra por streaming na página. */
export async function DeepSeekBalance({ credential }: { credential: Pick<SafeCredential, "id" | "label"> }) {
  const balance = await getDeepSeekBalance(credential.id);
  return (
    <BalanceCard label={credential.label}>
      <BalanceValue balance={balance} />
    </BalanceCard>
  );
}

export function DeepSeekBalanceLoading({ label }: { label: string }) {
  return (
    <BalanceCard label={label}>
      <p role="status" className="mt-1 text-sm text-muted">Consultando a DeepSeek</p>
    </BalanceCard>
  );
}

function BalanceCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-surface border border-line bg-soft p-4 @2xl:p-6">
      <p className="wrap-anywhere text-sm text-muted">Saldo · {label}</p>
      {children}
    </div>
  );
}

function BalanceValue({ balance }: { balance: AccountBalance }) {
  if (balance.status !== "ok") {
    return (
      <p className="mt-1 text-sm leading-relaxed text-fg-soft">
        {balance.status === "refused"
          ? "A DeepSeek não aceitou esta chave. Confira em Chaves."
          : "A DeepSeek não respondeu. Recarregue a página para tentar de novo."}
      </p>
    );
  }
  return (
    <>
      {balance.amounts.map((amount) => (
        <div key={amount.currency}>
          <p className="mt-1 font-display text-3xl font-semibold tabular-nums text-fg">{money(amount.total, amount.currency)}</p>
          {amount.granted > 0 && (
            <p className="mt-1 text-sm tabular-nums text-muted">
              {money(amount.toppedUp, amount.currency)} de recarga e {money(amount.granted, amount.currency)} de bônus
            </p>
          )}
        </div>
      ))}
      {!balance.canCall && (
        <p className="mt-2 flex items-start gap-2 text-sm text-fg">
          <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-danger" />
          Saldo insuficiente. A DeepSeek não aceita novas chamadas até você recarregar.
        </p>
      )}
    </>
  );
}

/** Dólar ou yuan, como a DeepSeek cobra. `formatBRL` é só para valores em real. */
function money(value: number, currency: BalanceAmount["currency"]) {
  return value.toLocaleString("pt-BR", { style: "currency", currency });
}
