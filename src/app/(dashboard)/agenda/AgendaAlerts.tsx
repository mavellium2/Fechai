import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { AGENDA_MAX_OCCURRENCES } from "@/modules/scheduling/icloud";
import type { ExternalAgendas } from "./agenda-entries";

/** O que não carregou, ou veio incompleto, das agendas de fora. */
export function ExternalAgendaAlerts({ agendas }: { agendas: ExternalAgendas | null }) {
  const agenda = agendas?.[0] ?? null;
  const phone = agendas?.[1] ?? null;
  return (
    <>
      {/* Sem a leitura, o calendário mostraria dias livres que estão cheios lá. */}
      {agenda?.status === "error" && (
        <Alert tone="warn" title="Consultas do Clinicorp não carregaram">
          {agenda.error} O calendário abaixo mostra só o que foi marcado pelo fechai.
          A agenda tenta de novo sozinha a cada 15 segundos, ou clique em Atualizar.
        </Alert>
      )}
      {phone?.status === "error" && (
        <Alert tone="warn" title="Eventos do Calendário da Apple não carregaram">
          {phone.error} O calendário abaixo não mostra o que está no iPhone, e o agente só oferece horários se
          conseguir conferir lá. A agenda tenta de novo sozinha a cada 15 segundos, ou clique em Atualizar.
        </Alert>
      )}
      {phone?.status === "ok" && phone.skipped > 0 && (
        <Alert tone="info">
          {phone.skipped === 1
            ? "1 evento do Calendário da Apple não pôde ser lido e não aparece no calendário."
            : `${phone.skipped} eventos do Calendário da Apple não puderam ser lidos e não aparecem no calendário.`}{" "}
          Confira direto no iPhone.
        </Alert>
      )}
      {phone?.status === "ok" && phone.truncated && (
        <Alert tone="info">
          O iPhone tem mais de {AGENDA_MAX_OCCURRENCES} ocorrências neste mês (uma repetição sem fim, por exemplo).
          A agenda mostra só as primeiras.
        </Alert>
      )}
      {agenda?.status === "ok" && agenda.skipped > 0 && (
        <Alert tone="info">
          {agenda.skipped === 1
            ? "1 consulta do Clinicorp veio sem data ou horário legível e não aparece no calendário."
            : `${agenda.skipped} consultas do Clinicorp vieram sem data ou horário legível e não aparecem no calendário.`}{" "}
          Confira direto no Clinicorp.
        </Alert>
      )}
    </>
  );
}

/** Volta da conexão com o Google e o que impede o agente de marcar sozinho. */
export function AgendaNotices({ google, primaryAgent, actionEnabled }: {
  google: string | undefined;
  primaryAgent: { id: string; name: string; enabled: boolean } | null;
  /** A ação "Agendar horário" do agente principal está ligada. */
  actionEnabled: boolean;
}) {
  return (
    <>
      {/* Resultado da ida ao Google — a rota de callback devolve por query. */}
      {google === "conectado" && <Alert tone="success">Google Agenda conectado.</Alert>}
      {google === "cancelado" && (
        <Alert tone="info">Conexão com o Google cancelada. Nada foi alterado.</Alert>
      )}
      {google === "erro" && (
        <Alert tone="danger">
          Não conseguimos conectar ao Google Agenda. Tente de novo em alguns instantes.
        </Alert>
      )}
      {google === "indisponivel" && (
        <Alert tone="warn">
          A integração com o Google não está configurada nesta instalação.
        </Alert>
      )}

      {/* O caminho para o agente marcar sozinho, dito onde a dúvida aparece:
          quem abre a Agenda vazia precisa saber que existe um toggle a ligar. */}
      {primaryAgent && !actionEnabled && (
        <Alert tone="info" title="Seu agente ainda não marca horários">
          A ação <strong className="font-medium">Agendar horário</strong> está desligada. Ligue no
          passo “Ações” do agente para ele combinar data e hora durante a conversa —{" "}
          <Link
            href={`/agentes/${primaryAgent.id}`}
            className="underline underline-offset-2 hover:text-white"
          >
            abrir {primaryAgent.name}
          </Link>
          .
        </Alert>
      )}

      {actionEnabled && primaryAgent && !primaryAgent.enabled && (
        <Alert tone="warn">
          O agente está desligado, então ninguém está marcando horários pelas conversas.
        </Alert>
      )}
    </>
  );
}
