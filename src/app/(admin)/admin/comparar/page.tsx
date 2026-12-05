import type { Metadata } from "next";
import Link from "next/link";
import { GitCompareArrows, X } from "lucide-react";
import { requireSuperadmin } from "@/lib/session";
import { formatBRL } from "@/lib/format";
import { ATTRIBUTES, distribution, labelOf } from "@/modules/client-profile/compare";
import { loadComparison, type ComparedClient } from "@/modules/client-profile/compare-service";
import { serviceLabel } from "@/modules/client-profile/suppliers";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Comparar clientes" };

const GROUPS = [
  { value: "", label: "Todos os clientes" },
  { value: "ideal", label: "Perfil que queremos" },
] as const;

const COLUMNS = ["niche", "city", "professionalCount", "revenueRange", "buyReasons", "buyBlockers"];

function href(group: string, filter: string) {
  const query = new URLSearchParams({ ...(group ? { grupo: group } : {}), ...(filter ? { f: filter } : {}) }).toString();
  return `/admin/comparar${query ? `?${query}` : ""}`;
}

/** O que os clientes têm em comum, e quais deles queremos repetir. */
export default async function CompararPage({ searchParams }: { searchParams: Promise<{ grupo?: string; f?: string }> }) {
  await requireSuperadmin();
  const sp = await searchParams;
  const group = sp.grupo === "ideal" ? "ideal" : "";
  const [filterKey, ...rest] = (sp.f ?? "").split(":");
  const filterAttribute = ATTRIBUTES.find((item) => item.key === filterKey);
  const filterValue = rest.join(":");
  const filter = filterAttribute && filterValue ? `${filterKey}:${filterValue}` : "";

  const all = await loadComparison();
  const selected = all.filter((client) => (!group || client.fit === "sim") && (!filter || client.facts[filterKey!]?.includes(filterValue)));
  const narrowed = Boolean(group || filter);
  const facts = selected.map((client) => client.facts);
  const results = ATTRIBUTES.map((attribute) => ({ attribute, ...distribution(attribute, facts, narrowed ? all.map((client) => client.facts) : null) }));
  const empty = results.filter((result) => !result.informed).map((result) => result.attribute.label);
  const sections = [...new Set(ATTRIBUTES.map((attribute) => attribute.group))];
  const classified = all.filter((client) => client.fit).length;

  return (
    <div className="w-full space-y-6">
      <PageHeader eyebrow="admin" title="Comparar clientes"
        actions={<span className="font-mono text-micro uppercase tracking-[0.15em] text-white/60">{selected.length} de {all.length}</span>} />

      <Card className="settings-surface space-y-3 p-4">
        <nav aria-label="Grupo comparado" className="flex flex-wrap items-center gap-2">
          {GROUPS.map((item) => (
            <Link key={item.value} href={href(item.value, filter)} aria-current={group === item.value ? "page" : undefined}
              className={cn("rounded-control border px-3 py-2 text-sm", group === item.value ? "border-white/20 bg-white/10 font-medium text-white" : "border-white/10 text-white/70 hover:bg-white/5")}>
              {item.label}
            </Link>
          ))}
          {filter && (
            <Link href={href(group, "")} className="inline-flex items-center gap-2 rounded-control border border-iris/60 bg-iris/20 px-3 py-2 text-sm text-white">
              {filterAttribute!.label}: {labelOf(filterAttribute!, filterValue)}<X size={14} aria-label="Remover filtro" />
            </Link>
          )}
        </nav>
        <p className="text-sm text-white/60">
          Clique numa resposta para ver só quem a tem. {narrowed ? "Ao lado de cada uma, quanto ela aparece entre todos." : "Os percentuais são sobre quem informou."}
          {" "}{classified} de {all.length} classificados em “Queremos mais clientes assim?” (ficha, Por que fecharam).
        </p>
      </Card>

      {!selected.length ? (
        <div className="rounded-surface border border-white/10 bg-white/5">
          <EmptyState icon={GitCompareArrows} title={all.length ? "Nenhum cliente neste recorte" : "Nenhum cliente ainda"}
            description={group ? "Marque na ficha, em Por que fecharam, quais clientes vocês querem repetir." : "Remova o filtro para ver todos."} />
        </div>
      ) : (
        <>
          {sections.map((section) => {
            const own = results.filter((result) => result.attribute.group === section && result.informed);
            if (!own.length) return null;
            return (
              <section key={section} aria-label={section} className="space-y-3">
                <h2 className="font-display text-base font-semibold text-white">{section}</h2>
                <div className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">
                  {own.map(({ attribute, informed, shares }) => (
                    <Card key={attribute.key} className="settings-surface min-w-0 p-4">
                      <h3 className="text-sm font-medium text-white">{attribute.label}</h3>
                      <p className="mb-3 text-xs text-white/55">{informed} de {selected.length} informaram</p>
                      <ul className="space-y-2">
                        {shares.slice(0, 8).map((share) => (
                          <li key={share.value}>
                            <Link href={href(group, `${attribute.key}:${share.value}`)} className="block rounded-control focus-visible:ring-2 focus-visible:ring-iris">
                              <span className="flex justify-between gap-3 text-sm">
                                <span className="min-w-0 break-words text-white/90">{share.label}</span>
                                <span className="shrink-0 tabular-nums text-white">{share.count} · {share.percent}%
                                  {share.basePercent !== null && <span className="text-white/55"> (todos {share.basePercent}%)</span>}
                                </span>
                              </span>
                              <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-white/10"><span className="block h-full rounded-full bg-iris" style={{ width: `${share.percent}%` }} /></span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                      {shares.length > 8 && <p className="mt-2 text-xs text-white/55">e mais {shares.length - 8}</p>}
                    </Card>
                  ))}
                </div>
              </section>
            );
          })}

          <Words clients={selected} />

          <Card className="settings-surface min-w-0 p-4">
            <h2 className="font-display mb-3 text-base font-semibold text-white">Lado a lado</h2>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Clientes lado a lado (rolagem horizontal)">
              <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-white/55">
                    {["Cliente", ...COLUMNS.map((key) => ATTRIBUTES.find((item) => item.key === key)!.label), "Paga hoje"].map((label) => <th key={label} scope="col" className="pb-2 pr-4 font-medium">{label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {selected.map((client) => (
                    <tr key={client.id} className="border-t border-white/10 align-top first:border-t-0">
                      <th scope="row" className="py-2 pr-4 font-medium">
                        <Link href={`/admin/clientes/${client.id}`} className="text-white underline decoration-white/30">{client.name}</Link>
                        {client.suspended && <span className="block text-xs font-normal text-white/55">Suspenso</span>}
                      </th>
                      {COLUMNS.map((key) => {
                        const attribute = ATTRIBUTES.find((item) => item.key === key)!;
                        return <td key={key} className="py-2 pr-4 text-white/80">{client.facts[key]?.map((value) => labelOf(attribute, value)).join(", ") || "—"}</td>;
                      })}
                      <td className="py-2 pr-4 tabular-nums text-white/80">{formatBRL(client.priceCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {empty.length > 0 && <p className="text-sm text-white/55">Ainda sem dados neste recorte: {empty.join(", ")}.</p>}
        </>
      )}
    </div>
  );
}

/** O que não vira barra: as explicações escritas. */
function Words({ clients }: { clients: ComparedClient[] }) {
  const lists = [
    { title: "Por que fecharam, nas palavras anotadas", items: clients.flatMap((client) => (client.reasonNotes ? [{ client, text: client.reasonNotes }] : [])) },
    { title: "O que quase impediu", items: clients.flatMap((client) => (client.blockerNotes ? [{ client, text: client.blockerNotes }] : [])) },
    { title: "Por que saíram de outras empresas e softwares", items: clients.flatMap((client) => client.departures.map((item) => ({ client, text: `${item.company} (${serviceLabel(item.service)}): ${item.reason}` }))) },
  ].filter((list) => list.items.length);
  if (!lists.length) return null;
  return (
    <div className="grid items-start gap-3 xl:grid-cols-3">
      {lists.map((list) => (
        <Card key={list.title} className="settings-surface min-w-0 p-4">
          <h2 className="mb-3 text-sm font-medium text-white">{list.title}</h2>
          <ul className="space-y-3">
            {list.items.map(({ client, text }, index) => (
              <li key={`${client.id}-${index}`} className="text-sm">
                <p className="whitespace-pre-line break-words text-white/90">{text}</p>
                <Link href={`/admin/clientes/${client.id}`} className="text-xs text-white/55 underline">{client.name}</Link>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
