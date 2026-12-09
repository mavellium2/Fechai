import { Download, History } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { dateLabel, timeLabel } from "@/lib/format";
import { requireProductAccess } from "@/lib/require-product";
import { requirePagePermission } from "@/lib/session";
import { listTenantAuditHistory, tenantAuditFilters, tenantAuditOptions, tenantAuditScope } from "@/modules/audit/tenant-history";
import { HistoryFilters } from "./HistoryFilters";

export const metadata: Metadata = { title: "Histórico de auditoria" };

export default async function TenantHistoryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireProductAccess();
  const { member } = await requirePagePermission("auditoria:ver");
  const scope = await tenantAuditScope(member);
  if (!scope) notFound();

  const filters = tenantAuditFilters(await searchParams);
  const [{ rows, nextCursor }, options] = await Promise.all([
    listTenantAuditHistory(scope, filters),
    tenantAuditOptions(scope),
  ]);
  const { cursor: currentCursor, ...selection } = filters;
  const query = new URLSearchParams(selection).toString();
  const nextQuery = nextCursor ? new URLSearchParams({ ...selection, cursor: nextCursor }).toString() : null;

  return (
    <Card className="settings-surface min-w-0 space-y-4 p-5 lg:p-6">
      <CardTitle
        hint="Eventos da sua conta. O filtro por unidade usa o vínculo registrado no evento."
        action={<ButtonLink href={`/api/configuracoes/historico/exportar${query ? `?${query}` : ""}`} download prefetch={false} variant="outline" size="sm">
          <Download size={14} aria-hidden />Exportar CSV
        </ButtonLink>}
      >
        Histórico de auditoria
      </CardTitle>
      <HistoryFilters key={query} filters={selection} {...options} />
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-white/15 text-xs text-white/60">
              <tr>{["Data e hora", "Pessoa", "Evento", "Unidade", "IP"].map((heading) => (
                <th key={heading} scope="col" className="px-2 py-2 font-medium">{heading}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {rows.map((row) => (
                <tr key={row.id} className="align-top text-white/80">
                  <td className="px-2 py-3"><time dateTime={row.createdAt.toISOString()}>{dateLabel(row.createdAt)}, {timeLabel(row.createdAt)}</time></td>
                  <td className="px-2 py-3"><div>{row.actorLabel}</div><div className="text-xs text-white/60">{row.roleLabel}</div></td>
                  <td className="px-2 py-3">
                    <div className="font-medium text-white">{row.eventLabel}</div>
                    {row.supportDetail && (
                      <p className="mt-1 text-xs text-white/70">
                        Chamado {row.supportDetail.ticket} · {row.supportDetail.reason}
                      </p>
                    )}
                    {row.retentionSummary && (
                      <ul className="mt-1 space-y-1 text-xs text-white/70" aria-label="Resumo da simulação">
                        {row.retentionSummary.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    )}
                    {row.changes.length > 0 && (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer">Ver alterações</summary>
                        <dl className="mt-1 space-y-1">
                          {row.changes.map(({ field, before, after }) => (
                            <div key={field}><dt className="inline font-medium">{field}</dt>{" "}<dd className="inline">{before} → {after}</dd></div>
                          ))}
                        </dl>
                      </details>
                    )}
                  </td>
                  <td className="px-2 py-3">{row.unitLabel ?? "—"}</td>
                  <td className="px-2 py-3 font-mono text-xs">{row.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyState icon={History} title="Nenhum evento encontrado" description="Ajuste os filtros para consultar outros eventos." />}
      {(currentCursor || nextQuery) && (
        <nav aria-label="Paginação do histórico" className="flex flex-wrap gap-2">
          {currentCursor && <ButtonLink href={`/configuracoes/historico${query ? `?${query}` : ""}`} variant="ghost" size="sm">Voltar ao início</ButtonLink>}
          {nextQuery && <ButtonLink href={`/configuracoes/historico?${nextQuery}`} prefetch={false} variant="outline" size="sm">Eventos mais antigos</ButtonLink>}
        </nav>
      )}
    </Card>
  );
}
