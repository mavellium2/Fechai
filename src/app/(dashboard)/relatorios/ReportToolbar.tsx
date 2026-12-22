import { Download } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { FilterTabs } from "@/components/ui/filter-tabs";
import type { PeriodKey } from "@/modules/reports/service";
import type { UnitScope } from "@/modules/units/units";
import { RangePicker } from "./RangePicker";
import { ALL_UNITS, type CampaignSection, type ReportLinks, type View } from "./report-params";

/** Exportação e período, no cabeçalho da tela. */
export function ReportActions({ view, period, de, ate, links, unitParam, monthlyPdf, section }: {
  view: View;
  period: PeriodKey;
  de?: string;
  ate?: string;
  links: ReportLinks;
  unitParam: string | null;
  /** Mês aberto na visão mensal, para o PDF. */
  monthlyPdf: string | null;
  section?: CampaignSection;
}) {
  return (
    <>
      {view === "operacional" && (
        <ButtonLink prefetch={false} href={links.exportHref()} variant="outline" size="sm">
          <Download size={14} aria-hidden />
          Exportar CSV
        </ButtonLink>
      )}
      {monthlyPdf && <ButtonLink prefetch={false} href={`/relatorios/mensal/pdf?mes=${monthlyPdf}`} variant="outline" size="sm"><Download size={14} aria-hidden />Exportar PDF</ButtonLink>}
      {/* A série de afiliados é sempre mensal (competência da comissão),
          então um seletor de período aqui prometeria um recorte que o
          gráfico não faz. */}
      {view !== "afiliados" && view !== "mensal" && (
        <RangePicker active={de ? "custom" : period} de={de} ate={ate} visao={view}
          secao={section} unidade={unitParam ?? undefined} />
      )}
    </>
  );
}

/** Seletores de visão e de unidade. */
export function ReportToolbar({ view, links, units, affiliateOnly, isAffiliate, hasMonthly }: {
  view: View;
  links: ReportLinks;
  units: UnitScope | null;
  affiliateOnly: boolean;
  isAffiliate: boolean;
  /** A conta tem algum mês publicado. */
  hasMonthly: boolean;
}) {
  return (
    <>
      {/* Uma visão só (conta de afiliado puro) não precisa de seletor. */}
      {!affiliateOnly && (
        <FilterTabs
          accent="signal"
          className="gap-1 border-b border-ink/10 pb-3 panel:border-white/10 [&>a]:rounded-control [&>a:not([aria-current])]:text-neutral panel:[&>a:not([aria-current])]:text-white/75"
          label="Visão dos relatórios"
          options={[
            { key: "operacional", label: "Operacional" },
            ...(units?.restricted ? [] : [
              { key: "financeiro", label: "Financeiro" },
              { key: "leads", label: "Qualidade dos leads" },
              { key: "campanhas", label: "Campanhas" },
              { key: "satisfacao", label: "Satisfação" },
              ...(hasMonthly ? [{ key: "mensal", label: "Relatório mensal" }] : []),
            ]),
            ...(isAffiliate ? [{ key: "afiliados", label: "Afiliados" }] : []),
          ]}
          active={view}
          href={links.viewHref}
        />
      )}
      {view === "operacional" && units && units.units.length > 1 && (
        <FilterTabs
          accent="signal"
          label="Unidade"
          options={[
            { key: ALL_UNITS, label: units.restricted ? "Minhas unidades" : "Todas as unidades" },
            ...units.units.map((unit) => ({ key: unit.id, label: unit.name })),
          ]}
          active={units.selected ?? ALL_UNITS}
          href={links.unitHref}
        />
      )}
    </>
  );
}
