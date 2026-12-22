"use client";

import { ChartActions } from "@/components/charts/ChartActions";
import { ChartTable } from "@/components/charts/ChartTable";
import { FunnelChart } from "@/components/charts/FunnelChart";
import { Card, CardTitle } from "@/components/ui/card";
import { formatBRL } from "@/lib/format";
import type { BirthdayResults } from "@/modules/reports/birthday-results";

export function BirthdayResultsCard({ results, valuePerLeadCents }: {
  results: BirthdayResults;
  valuePerLeadCents: number | null;
}) {
  const { sent, replied, booked, attended, returnCents, days } = results;
  const steps = [
    { name: "Mensagens enviadas", count: sent },
    { name: "Respostas", count: replied },
    { name: "Agendamentos", count: booked },
    { name: "Comparecimentos", count: attended },
  ];
  const title = "Mensagens de aniversário";
  const estimate = returnCents === null ? "A definir" : formatBRL(returnCents);
  const hint = `Respostas e agendamentos em até ${days} dias após o envio, dentro do período selecionado.`;
  const description = "Contamos envios automáticos vinculados a conversas reais, sem falha de entrega registrada. Para cada envio, consideramos a primeira resposta e o primeiro agendamento válido feito depois dela. O comparecimento exige uma consulta no período com presença registrada. O retorno usa o valor por lead da clínica e já faz parte do total estimado do Financeiro. A associação com a mensagem não comprova pagamento.";

  return (
    <Card className="space-y-4 p-4 sm:p-6">
      <CardTitle action={
        <ChartActions
          label="mensagens de aniversário"
          title={title}
          hint={hint}
          description={description}
          sources={[
            ["Origem", "CRM · WhatsApp"],
            ["Valor por lead", valuePerLeadCents === null ? "A definir" : formatBRL(valuePerLeadCents)],
            ["Agendamentos cancelados", "Excluídos"],
          ]}
          full={<>
            {sent > 0 && <FunnelChart steps={steps} />}
            <ChartTable head={["Etapa", "Total"]} rows={steps.map(s => [s.name, String(s.count)])}
              foot={["Retorno estimado", estimate]} />
          </>}
        />
      }>{title}</CardTitle>
      {sent === 0 ? (
        <p className="text-sm text-neutral panel:text-white/60">Nenhuma mensagem de aniversário enviada neste período.</p>
      ) : (
        <div className="grid items-center gap-6 md:grid-cols-[2fr_3fr]">
          <div className="space-y-2 text-sm text-neutral panel:text-white/65">
            <p>Retorno estimado</p>
            {valuePerLeadCents === null ? (
              <p>Defina o valor do lead acima para estimar o retorno dos agendamentos.</p>
            ) : (<>
              <p className="font-display text-3xl font-bold tabular-nums text-ink panel:text-white">{estimate}</p>
              <p>{booked} {booked === 1 ? "agendamento" : "agendamentos"} × {formatBRL(valuePerLeadCents)}</p>
            </>)}
            <p>{hint}</p>
          </div>
          <FunnelChart steps={steps} />
        </div>
      )}
    </Card>
  );
}
