"use client";

import { useCallback, useState } from "react";
import { ArrowLeftRight, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { dateLabel, formatBRL } from "@/lib/format";
import { LOSS_REASON_LABELS } from "@/modules/opportunities/labels";
import type { ContactProfile } from "@/modules/contacts/profile";
import { EditOpportunityDialog, MoveDialog, NewOpportunityDialog, type OpportunityRef } from "../../crm/FunnelDialogs";

type Opportunity = ContactProfile["opportunities"][number];
type Funnel = { key: string; name: string; stages: { id: string; name: string; outcome: "open" | "won" | "lost" }[] };
type Dialog =
  | { kind: "move" | "edit"; card: OpportunityRef; funnel: string }
  | { kind: "new"; funnel: string; suggestion: string; previous?: string; heading: string };

/** Negócios do contato, abertos e encerrados, com as mesmas ações do quadro. */
export function Opportunities({ contact, opportunities, funnels, interests, users, canOperate, empty, now }: {
  contact: { leadId: string; name: string }; opportunities: Opportunity[]; funnels: Funnel[];
  interests: { value: string; label: string }[]; users: { id: string; name: string }[]; canOperate: boolean; empty: string; now: number;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const ref = (item: Opportunity): OpportunityRef => ({
    id: item.id, stageId: item.stageId, leadId: contact.leadId, name: contact.name, title: item.title, interest: item.interest, valueCents: item.valueCents,
  });
  const names = funnels.map(({ key, name }) => ({ key, name }));

  return (
    <div className="space-y-4">
      {canOperate && funnels.length > 0 && (
        <Button type="button" variant="action" size="sm"
          onClick={() => setDialog({ kind: "new", funnel: funnels[0].key, suggestion: "", heading: "Nova oportunidade" })}>
          <Plus size={14} aria-hidden />Nova oportunidade
        </Button>
      )}
      {opportunities.length === 0 ? <p className="text-sm text-white/60">{empty}</p> : (
        <ul className="divide-y divide-white/10">
          {opportunities.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1 basis-56">
                <p className="break-words text-sm font-medium text-white">
                  {item.title}{item.valueCents !== null && <span className="font-mono"> · {formatBRL(item.valueCents)}</span>}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/55">
                  <Badge tone={item.stage.outcome === "won" ? "success" : item.stage.outcome === "lost" ? "warn" : "iris"}>{item.stage.name}</Badge>
                  {item.stage.pipeline.name} · aberta em {dateLabel(item.openedAt)}
                  {item.closedAt && ` · encerrada em ${dateLabel(item.closedAt)}`}
                  {item.stage.outcome === "open" && ` · parada há ${Math.max(0, Math.floor((now - item.stageChangedAt.getTime()) / 86_400_000))} dias`}
                </p>
                <p className="mt-1 text-xs text-white/55">Responsável: {item.owner ? item.owner.name?.trim() || item.owner.email : "ninguém"}</p>
                {item.lossReason && (
                  <p className="mt-1 break-words text-xs text-white/55">Motivo: {LOSS_REASON_LABELS[item.lossReason]}{item.lossNote ? ` — ${item.lossNote}` : ""}</p>
                )}
              </div>
              {canOperate && (
                <div className="flex gap-2">
                  <Button type="button" variant="action" size="sm" aria-label={`Mover ${item.title}`}
                    onClick={() => setDialog({ kind: "move", card: ref(item), funnel: item.stage.pipeline.key })}><ArrowLeftRight size={14} aria-hidden />Mover</Button>
                  <Button type="button" variant="action" size="sm" aria-label={`Editar ${item.title}`}
                    onClick={() => setDialog({ kind: "edit", card: ref(item), funnel: item.stage.pipeline.key })}><Pencil size={14} aria-hidden />Editar</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog?.kind === "move" && (
        <MoveDialog key={dialog.card.id} card={dialog.card} stages={funnels.find(({ key }) => key === dialog.funnel)?.stages ?? []}
          close={() => setDialog((open) => open?.kind === "move" ? null : open)}
          onMoved={(moved) => {
            if (moved.funnel === "first_visit" && moved.column === "starting_treatment" && funnels.some(({ key }) => key === "treatment")) {
              setDialog({ kind: "new", funnel: "treatment", previous: moved.card.id, heading: "Abrir o tratamento?",
                suggestion: moved.card.title === "Primeira avaliação" ? "Tratamento" : moved.card.title });
            }
          }} />
      )}
      {dialog?.kind === "edit" && <EditOpportunityDialog card={dialog.card} interests={interests} close={close}
        owners={{ users, current: opportunities.find(({ id }) => id === dialog.card.id)?.ownerUserId ?? null }} />}
      {dialog?.kind === "new" && <NewOpportunityDialog card={contact} funnels={names} funnelKey={dialog.funnel}
        suggestion={dialog.suggestion} previous={dialog.previous} heading={dialog.heading} close={close} />}
    </div>
  );
}
