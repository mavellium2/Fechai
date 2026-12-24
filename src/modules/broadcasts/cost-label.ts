import { formatBRL } from "@/lib/format";
import type { BroadcastCost } from "./cost";

type Money = (cents: number) => string;

/**
 * Texto do custo de um disparo (tabela "Texto do custo em cada situação" do SDD).
 * Função pura: sem banco, usável em componente de cliente (só importa o tipo).
 * Devolve null quando a tela não deve mostrar custo.
 *
 * "Andamento" = disparo na fila ou pausado (`queued`/`paused`). "Aguardando
 * entrega" = enviado (aceito pela Meta) sem nenhuma entrega confirmada ainda.
 */
export function broadcastCostText(
  cost: BroadcastCost | undefined,
  status: string,
  format: Money = formatBRL,
): string | null {
  if (status === "draft")
    return cost && cost.tests > 0 ? `${format(cost.testCents)} em testes` : null;
  const c = cost ?? { costCents: 0, sent: 0, delivered: 0, uncosted: 0 };
  if (status === "queued" || status === "paused") return `${format(c.costCents)} até agora`;
  if (c.delivered === 0) return c.sent > 0 ? "Aguardando entrega" : format(0);
  if (c.uncosted >= c.delivered) return "Sem custo registrado";
  if (c.uncosted > 0) {
    const n = c.uncosted;
    return `${format(c.costCents)} · ${n} ${n === 1 ? "entrega sem custo registrado" : "entregas sem custo registrado"}`;
  }
  return format(c.costCents);
}
