import { Download } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { FilterTabs } from "@/components/ui/filter-tabs";
import type { PeriodKey } from "@/modules/reports/service";
import type { UnitScope } from "@/modules/units/units";
import { RangePicker } from "./RangePicker";
import { ALL_UNITS, type CampaignSection, type ReportLinks, type View } from "./report-params";

/** Seletores de visão, período e unidade, e o botão de exportar. */
export function ReportToolbar({ view, period, de, ate, links, units, affiliateOnly, isAffiliate, hasMonthly, monthlyPdf, section }: {
  view: View;
  period: PeriodKey;
  de?: string;
  ate?: string;
  links: ReportLinks;
  units: UnitScope | null;
  affiliateOnly: boolean;
  isAffiliate: boolean;
  /** A conta tem algum mês publicado. */
  hasMonthly: boolean;
  /** Mês aberto na visão mensal, para o PDF. */
  monthlyPdf: string | null;
  section?: CampaignSection;
}) {
  const unitParam = units?.selected ?? null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {/* Uma visão só (conta de afiliado puro) não precisa de seletor. */}
        {!affiliateOnly && (
          <FilterTabs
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
        {/* A série de afiliados é sempre mensal (competência da comissão),
            então um seletor de período aqui prometeria um recorte que o
            gráfico não faz. */}
        {view !== "afiliados" && view !== "mensal" && (
          <RangePicker active={de ? "custom" : period} de={de} ate={ate} visao={view}
            secao={section} unidade={unitParam ?? undefined} />
        )}
        {view === "operacional" && units && units.units.length > 1 && (
          <FilterTabs
            label="Unidade"
            options={[
              { key: ALL_UNITS, label: units.restricted ? "Minhas unidades" : "Todas as unidades" },
              ...units.units.map((unit) => ({ key: unit.id, label: unit.name })),
            ]}
            active={unitParam ?? ALL_UNITS}
            href={links.unitHref}
          />
        )}
      </div>
      {view === "operacional" && (
        <ButtonLink href={links.exportHref()} variant="outline" size="sm">
          <Download size={14} aria-hidden />
          Exportar CSV
        </ButtonLink>
      )}
      {monthlyPdf && <ButtonLink href={`/relatorios/mensal/pdf?mes=${monthlyPdf}`} variant="outline" size="sm"><Download size={14} aria-hidden />Exportar PDF</ButtonLink>}
    </div>
  );
}
