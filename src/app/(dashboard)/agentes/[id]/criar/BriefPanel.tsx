"use client";

import { CircleAlert, CircleCheck, CircleDashed, SkipForward } from "lucide-react";
import { STATUS_LABEL, answerRequest, type ItemStatus, type PanelItem } from "@/modules/first-agent/brief-panel";

const ICON = { feito: CircleCheck, a_confirmar: CircleAlert, pulado: SkipForward, pendente: CircleDashed } as const;

type Props = {
  items: PanelItem[];
  progress: { done: number; total: number; percent: number };
  /** Nomes dos outros agentes da conta, para o aviso de impacto. */
  otherAgents: string[];
  onAsk: (text: string) => void;
};

/** "Seu agente": a ficha em blocos. Clicar num item pede ao chat para mudar ou responder. */
export function BriefPanel({ items, progress, otherAgents, onAsk }: Props) {
  return (
    <section className="criar-ficha" aria-labelledby="criar-ficha-titulo">
      <h2 id="criar-ficha-titulo">Seu agente</h2>
      <div className="criar-progress">
        <div role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label="Blocos da ficha tratados" className="criar-progress-bar">
          <span style={{ width: `${progress.percent}%` }} />
        </div>
        <p>{progress.done} de {progress.total} blocos</p>
      </div>
      <ul className="criar-ficha-list">
        {items.map((item) => {
          const Icon = ICON[item.status];
          const request = item.status === "pendente" ? answerRequest(item.code) : item.changeRequest;
          return (
            <li key={item.code}>
              <button type="button" className={`criar-item criar-item-${item.status}`} onClick={() => onAsk(request)}
                aria-label={`${item.title}: ${STATUS_LABEL[item.status]}. ${item.status === "pendente" ? "Responder no chat" : "Pedir para mudar no chat"}`}>
                <Icon size={18} aria-hidden />
                <span className="criar-item-text">
                  <strong>{item.title}</strong>
                  <small>{item.summary || STATUS_LABEL[item.status]}</small>
                </span>
                <StatusTag status={item.status} />
              </button>
            </li>
          );
        })}
      </ul>
      {otherAgents.length > 0 && (
        <p className="criar-impacto">
          Dados do negócio (horário, equipe, preços) valem para todos os agentes: {otherAgents.join(", ")}. Se você mudar algum, o chat mostra quais agentes são afetados antes de aplicar.
        </p>
      )}
    </section>
  );
}

function StatusTag({ status }: { status: ItemStatus }) {
  return <span className={`criar-tag criar-tag-${status}`}>{STATUS_LABEL[status]}</span>;
}
