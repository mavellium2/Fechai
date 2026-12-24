import { Table2 } from "lucide-react";
import { FunnelChart, type FunnelStep } from "@/components/charts/FunnelChart";
import { Card, CardTitle } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Disclosure } from "@/components/ui/disclosure";

export function ReportFunnel({ steps, description, title = "Funil dos disparos" }: { steps: FunnelStep[]; description: string; title?: string }) {
  return (
    <Card>
      <CardTitle hint={description} hintInline>{title}</CardTitle>
      {steps[0]?.count > 0 && <FunnelChart steps={steps} />}
      <Disclosure label="Ver etapas em tabela" openLabel="Ocultar tabela" icon={Table2} className="mt-4">
        <div className="mt-4">
        <DataTable caption="Contagens e diferença em relação à etapa anterior" head={["Etapa", "Total", "Diferença"]}
          rows={steps.map((step, index) => {
            const previous = steps[index - 1];
            const delta = previous ? step.count - previous.count : null;
            return { id: step.name, cells: [step.name, String(step.count), delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta}`] };
          })} />
        </div>
      </Disclosure>
    </Card>
  );
}
