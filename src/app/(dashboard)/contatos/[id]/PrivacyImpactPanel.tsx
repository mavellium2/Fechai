import { FormFeedback } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import type { ContactPrivacyImpact } from "@/modules/contacts/privacy-impact";

const GROUPS = [
  {
    label: "Atendimento",
    rows: [
      ["conversations", "Conversas"],
      ["messages", "Mensagens"],
      ["voiceReferences", "Referências de áudio"],
      ["appointments", "Agendamentos vinculados"],
      ["appointmentsWithUnconfirmedName", "Agendamentos com nome ausente ou divergente"],
      ["appointmentReschedules", "Registros de remarcação"],
      ["insights", "Resumos e dados de atendimento"],
      ["knowledgeGapOccurrences", "Ocorrências de perguntas sem resposta"],
      ["conversationAssignments", "Atribuições da conversa"],
      ["handoffNotices", "Registros de transbordo"],
    ],
  },
  {
    label: "Cadastro e CRM",
    rows: [
      ["notes", "Anotações"],
      ["opportunities", "Oportunidades"],
      ["links", "Vínculos entre contatos"],
      ["patients", "Pacientes importados"],
      ["clinicorpRecords", "Consultas e orçamentos do Clinicorp"],
      ["tasks", "Tarefas"],
      ["tags", "Etiquetas do contato"],
      ["stageTransitions", "Mudanças de etapa"],
    ],
  },
  {
    label: "Envios e relatórios",
    rows: [
      ["satisfactionSurveys", "Pesquisas de satisfação"],
      ["satisfactionResponses", "Pesquisas respondidas"],
      ["broadcastRecipients", "Destinatários de disparos"],
      ["reminderDispatches", "Registros de lembretes"],
      ["campaignLinks", "Vínculos com campanhas"],
      ["adOrigins", "Registros de origem por anúncio"],
      ["reportEvents", "Eventos de relatório"],
    ],
  },
] as const;

const INTEGRATIONS = [
  ["whatsapp", "WhatsApp"],
  ["googleCalendar", "Google Agenda"],
  ["icloud", "Calendário da Apple"],
  ["clinicorp", "Clinicorp"],
  ["bitrix", "Bitrix24"],
] as const;

export function PrivacyImpactPanel({ base, impact }: { base: string; impact?: ContactPrivacyImpact | null }) {
  const query = `${base}?secao=privacidade`;
  const anchor = "#previa-de-eliminacao";

  if (impact === undefined) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-white/70">Confira os registros vinculados antes de decidir o que eliminar, anonimizar ou manter.</p>
        <ButtonLink href={`${query}&impacto=1${anchor}`} prefetch={false} variant="outline" size="sm">
          Ver prévia
        </ButtonLink>
      </div>
    );
  }

  const integrations = impact ? INTEGRATIONS.filter(([key]) => impact.external[key]).map(([, name]) => name) : [];
  return (
    <div className="space-y-4">
      {impact ? (
        <>
          {GROUPS.map(({ label, rows }) => (
            <div key={label} className="space-y-2">
              <h3 className="text-sm font-medium text-white">{label}</h3>
              <dl aria-label={label} className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map(([key, name]) => (
                  <div key={key}>
                    <dt className="text-xs text-white/60">{name}</dt>
                    <dd className="text-sm font-medium text-white">{impact.counts[key].toLocaleString("pt-BR")}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          <div className="space-y-1 text-sm text-white/70">
            <h3 className="font-medium text-white">Integrações a conferir</h3>
            {integrations.length ? (
              <ul className="list-disc pl-5">
                {integrations.map((name) => <li key={name}>{name}</li>)}
              </ul>
            ) : <p>A prévia não encontrou vínculos diretos com integrações no recorte consultado.</p>}
            <p>Confira também possíveis dados de terceiros, backups e relatórios aprovados antes de decidir o que manter.</p>
          </div>
        </>
      ) : <FormFeedback error="Não foi possível consultar a prévia. Volte e tente novamente." />}
      <ButtonLink href={query + anchor} prefetch={false} variant="outline" size="sm">Ocultar prévia</ButtonLink>
    </div>
  );
}
