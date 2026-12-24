import Link from "next/link";
import { DataTable } from "@/components/ui/data-table";
import { calendarDateLabel } from "@/lib/calendar-date";
import { formatBRL, formatTokens, formatUsd } from "@/lib/format";
import type { AiCosts } from "@/modules/admin/ai-cost";

/** Quanto a IA custa com cada cliente, ao lado do que ele paga. */
export function ClientCosts({ clients, countedFrom }: AiCosts) {
  return (
    <section aria-labelledby="clientes-titulo">
      <h3 id="clientes-titulo" className="font-display text-lg font-semibold text-white">Gasto por cliente</h3>
      <p className="mt-1 max-w-prose text-sm text-white/70">
        {clients.length === 0
          ? "O gasto de cada cliente aparece aqui a partir da próxima resposta da IA."
          : "Respostas de texto dos últimos 30 dias, com o custo em dólar na DeepSeek. Voz, transcrição de áudio e busca na base de conhecimento não entram."}
        {countedFrom && ` A separação por cliente começou em ${calendarDateLabel(countedFrom)}.`}
      </p>
      {clients.length > 0 && (
        <div className="mt-4 rounded-surface border border-white/10 bg-white/5 p-4 @2xl:p-6">
          <DataTable
            caption="Custo de IA e valor pago por cliente nos últimos 30 dias"
            head={["Cliente", "Custo de IA", "Tokens", "Paga hoje"]}
            rows={clients.map((client) => ({
              id: client.id,
              cells: [
                <Link key="cliente" href={`/admin/clientes/${client.id}?secao=plano`} className="text-white underline decoration-white/30">{client.name}</Link>,
                client.costMicros === null ? "Sem preço" : formatUsd(client.costMicros),
                formatTokens(client.tokens),
                formatBRL(client.priceCents),
              ],
            }))}
          />
        </div>
      )}
    </section>
  );
}
