"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldBan, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SidePanel } from "@/components/ui/side-panel";
import { revertAuditEvent } from "@/app/(admin)/security-actions";
import { dateLabel, dateTimeLabel, dayLabel, samePanelDay } from "@/lib/format";
import { LogDetail } from "./LogDetail";
import { canBlockIp, LogItem } from "./LogItem";
import { BlockIpDialog, type IpSummary } from "./BlockIpDialog";
import { ipSummaryFor } from "./actions";
import { filtersToHrefWithCursor, type LogFilterValues } from "./filter-url";

export type LogRow = {
  id: string;
  createdAt: string;
  event: string;
  label: string;
  kind: string;
  tenantId: string | null;
  tenantName: string | null;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string;
  impersonated: boolean;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  /** Quem é o lead, quando o evento só gravou o id (ver `admin/audit-query.ts`). */
  leadLabel: string | null;
  before: unknown;
  after: unknown;
  meta: unknown;
  ip: string | null;
  revertible: boolean;
  revertedAt: string | null;
  revertedByEmail: string | null;
};

/**
 * A lista de eventos.
 *
 * Uma linha do tempo separada por dia. Cada linha responde de imediato quando,
 * quem, em qual conta e o quê; o resto (o diff campo a campo) fica atrás de um
 * clique. O diff aberto em todas as linhas transformaria a página numa parede
 * de JSON: a maioria das visitas é para varrer a cronologia, não para ler um
 * evento específico.
 */
export function LogList({
  rows,
  nextCursor,
  filters,
  blockedIps,
}: {
  rows: LogRow[];
  nextCursor: string | null;
  /** O recorte em vigor — o "carregar mais" continua nele, não na lista toda. */
  filters: LogFilterValues;
  /** IPs desta página que já estão bloqueados — para não oferecer de novo. */
  blockedIps: string[];
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [feedback, setFeedback] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [blockTarget, setBlockTarget] = useState<IpSummary | null>(null);
  const router = useRouter();

  const open = rows.find((r) => r.id === openId) ?? null;
  const blocked = new Set(blockedIps);

  /**
   * Abre o diálogo já com o histórico do IP. O resumo é buscado no clique
   * (ver `ipSummaryFor`): calcular para as 50 linhas no carregamento seriam 50
   * agregações para números que quase sempre ninguém vai olhar.
   */
  function askBlock(ip: string, rowId: string) {
    setFeedback(null);
    start(async () => {
      const result = await ipSummaryFor(ip);
      if (!result.ok) {
        setFeedback({ id: rowId, ok: false, text: result.error });
        return;
      }
      setBlockTarget(result.summary);
    });
  }

  function revert(row: LogRow) {
    setFeedback(null);
    start(async () => {
      const result = await revertAuditEvent(row.id);
      setFeedback({
        id: row.id,
        ok: Boolean(result.ok),
        text: result.ok
          ? (result.info ?? "Evento desfeito.")
          : (result.error ?? "Não foi possível desfazer."),
      });
      // Deu certo: a linha vira "desfeito" e o alvo mudou de estado. Sem
      // recarregar, a tela seguiria oferecendo desfazer o que já foi desfeito.
      if (result.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {groupByDay(rows).map((day) => (
        <section key={day.key} aria-label={`Eventos: ${day.label}`}>
          <h3 className="mb-2 text-sm font-semibold text-white first-letter:uppercase">{day.label}</h3>
          <ul className="divide-y divide-white/10 rounded-surface border border-white/10 bg-white/5">
            {day.rows.map((row) => (
              <LogItem
                key={row.id}
                row={row}
                ipBlocked={Boolean(row.ip && blocked.has(row.ip))}
                pending={pending}
                message={feedback?.id === row.id ? feedback : null}
                onOpen={() => setOpenId(row.id)}
                onBlock={() => askBlock(row.ip!, row.id)}
              />
            ))}
          </ul>
        </section>
      ))}

      {nextCursor && (
        <div className="flex justify-center pt-2">
          <Button
            variant="outline"
            onClick={() => router.push(filtersToHrefWithCursor(filters, nextCursor))}
          >
            Carregar mais
          </Button>
        </div>
      )}

      <SidePanel
        open={Boolean(open)}
        onClose={() => setOpenId(null)}
        title={open?.label ?? ""}
        subtitle={
          open ? (
            <span className="text-sm">
              {dateTimeLabel(new Date(open.createdAt))} · {open.actorEmail ?? "Sistema"}
              {open.tenantName ? ` · ${open.tenantName}` : ""}
            </span>
          ) : undefined
        }
        footer={
          open && open.revertible && !open.revertedAt ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" disabled={pending} onClick={() => setOpenId(null)}>
                Fechar
              </Button>
              <Button
                variant="destructive"
                loading={pending}
                loadingLabel="Desfazendo"
                onClick={() => revert(open)}
              >
                <Undo2 size={15} aria-hidden />
                Desfazer este evento
              </Button>
            </div>
          ) : open && canBlockIp(open, Boolean(open.ip && blocked.has(open.ip))) ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpenId(null)}>Fechar</Button>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  setOpenId(null);
                  askBlock(open.ip!, open.id);
                }}
              >
                <ShieldBan size={16} aria-hidden />
                Bloquear este IP
              </Button>
            </div>
          ) : undefined
        }
      >
        {open && <LogDetail row={open} />}
      </SidePanel>

      <BlockIpDialog
        summary={blockTarget}
        open={Boolean(blockTarget)}
        onClose={() => setBlockTarget(null)}
      />
    </div>
  );
}

/** Junta os eventos seguidos do mesmo dia, no fuso do painel. A lista já vem do mais novo ao mais antigo. */
function groupByDay(rows: LogRow[]) {
  const days: { key: string; label: string; rows: LogRow[] }[] = [];
  for (const row of rows) {
    const date = new Date(row.createdAt);
    const last = days.at(-1);
    if (last && samePanelDay(new Date(last.rows[0].createdAt), date)) last.rows.push(row);
    else days.push({ key: row.id, label: dayTitle(date), rows: [row] });
  }
  return days;
}

/** "hoje, 22 de dezembro de 2026": a data completa sempre à vista. */
function dayTitle(date: Date) {
  const relative = dayLabel(date);
  return relative === "hoje" || relative === "ontem" ? `${relative}, ${dateLabel(date)}` : dateLabel(date);
}
