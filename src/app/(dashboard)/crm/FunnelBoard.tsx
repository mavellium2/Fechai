"use client";

import { isAttendanceColumn } from "@/modules/opportunities/migration-map";
import { startTransition, useActionState, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, GripVertical, LoaderCircle, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActionToast } from "@/components/ui/toast";
import type { ActionResult } from "@/components/ui/toast/types";
import { formatBRL } from "@/lib/format";
import { crmBoardHref, type CrmSearchParams } from "@/modules/crm/board-filters";
import { pruneDeparted, type CardDeparture } from "@/modules/crm/column-paging";
import { crmSlaLabel, crmSlaLevel, crmWaitMinutes, type CrmSlaLevel, type CrmSlaLimits } from "@/modules/crm/sla";
import type { FunnelCard, getFunnelBoard } from "@/modules/opportunities/board";
import { LOSS_REASON_LABELS } from "@/modules/opportunities/labels";
import { QueueActions } from "../conversas/fila/QueueActions";
import { CrmLeadCreateDialog } from "./CrmLeadCreateDialog";
import { CrmLeadDeleteDialog } from "./CrmLeadDeleteDialog";
import { CrmLiveSearch } from "./CrmLiveSearch";
import { loadMoreFunnelCards, moveFunnelCard } from "./funnel-actions";
import { EditOpportunityDialog, MoveDialog, NewOpportunityDialog, type FunnelMoved } from "./FunnelDialogs";
import { useBoardPan } from "./useBoardPan";
import { useCrmLiveRefresh } from "./useCrmLiveRefresh";

type Board = Awaited<ReturnType<typeof getFunnelBoard>>;
type Column = Board["columns"][number];
type Funnel = { key: string; name: string; stages: Board["funnel"]["stages"] };
type Dialog =
  | { kind: "move"; card: FunnelCard; to?: string }
  | { kind: "edit"; card: FunnelCard }
  | { kind: "new"; card: FunnelCard; funnel: string; suggestion: string; previous?: string; heading: string }
  | { kind: "contact" }
  | { kind: "delete"; card: FunnelCard };

function since(value: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60_000));
  if (minutes < 1) return "há menos de 1 min";
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  return `há ${Math.floor(minutes / 1440)} d`;
}

const slaDot: Record<CrmSlaLevel, string> = { ok: "bg-success", alert: "bg-warn", late: "bg-danger", unknown: "bg-neutral" };

/** Quem está atendendo a conversa e a troca em um clique. Não muda a coluna. */
function Attendance({ card, column, now, sla, canAttend }: {
  card: FunnelCard; column: Column; now: number; sla: CrmSlaLimits; canAttend: boolean;
}) {
  const attendance = card.attendance;
  if (!attendance) return null;
  const { situation, attendant, waitingSince } = attendance;
  const minutes = crmWaitMinutes(waitingSince, now);
  const label = situation === "ai" ? "IA atendendo"
    : situation === "waiting" ? "Aguardando a equipe"
      : situation === "human" ? attendant ?? "Equipe atendendo" : "Atendimento encerrado";
  const tone = situation === "waiting" ? "border-warn/50 bg-warn/15" : "border-ink/10 bg-ink/5 panel:border-white/10 panel:bg-white/10";
  const switchable = isAttendanceColumn(column.systemKey) || situation === "waiting" || situation === "human";
  return (
    <div className="mt-2 space-y-2">
      <p className={`inline-flex max-w-full items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs [overflow-wrap:anywhere] ${tone}`}>
        <span className="sr-only">Atendimento: </span>{label}
        {situation === "waiting" && waitingSince && (
          <><span aria-hidden className={`size-1.5 shrink-0 rounded-full ${slaDot[crmSlaLevel(minutes, sla)]}`} />{crmSlaLabel(minutes, sla)}</>
        )}
      </p>
      {canAttend && switchable && (
        <QueueActions id={attendance.conversationId} name={card.name} situation={situation} assigned={Boolean(attendant)} allowClose={false} />
      )}
    </div>
  );
}

/**
 * Lista de uma coluna; os próximos lotes saem quando o fim aparece. `departure`
 * tira dos lotes carregados o card que acabou de sair desta coluna.
 */
function ColumnList({ column, params, departure, onBusy, children }: {
  column: Column; params: CrmSearchParams; departure: CardDeparture | null; onBusy: (busy: boolean) => void; children: (cards: FunnelCard[]) => ReactNode;
}) {
  const [extra, setExtra] = useState<FunnelCard[]>([]);
  const [seenDeparture, setSeenDeparture] = useState(departure);
  if (seenDeparture !== departure) {
    setSeenDeparture(departure);
    setExtra((current) => pruneDeparted(current, departure, column.id));
  }
  const [cursor, setCursor] = useState(column.cursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const sentinel = useRef<HTMLLIElement>(null);
  const busy = useRef(false);
  useEffect(() => () => onBusy(false), [onBusy]);

  const load = useCallback(async () => {
    if (busy.current || !cursor) return;
    busy.current = true;
    setLoading(true);
    setError("");
    onBusy(true);
    try {
      const result = await loadMoreFunnelCards(params, column.id, cursor);
      if (!result.ok) return setError(result.error);
      setExtra((current) => {
        const known = new Set([...column.cards, ...current].map(({ id }) => id));
        return [...current, ...result.cards.filter(({ id }) => !known.has(id))];
      });
      setCursor(result.cursor);
    } finally {
      busy.current = false;
      setLoading(false);
      onBusy(false);
    }
  }, [column.id, column.cards, cursor, params, onBusy]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !cursor || loading || error) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) void load();
    }, { rootMargin: "240px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [cursor, loading, error, load]);

  const cards = [...column.cards, ...extra];
  return (
    <ul className={`flex min-h-0 flex-col gap-2 md:flex-1 ${cards.length ? "md:overflow-y-auto md:overscroll-contain md:pr-1" : ""}`}>
      {children(cards)}
      <li ref={sentinel} className="shrink-0 pt-1 text-center text-xs text-neutral panel:text-white/55">
        {loading && <span className="inline-flex items-center gap-1.5"><LoaderCircle size={13} aria-hidden className="animate-spin" />Carregando mais…</span>}
        {!loading && error && <span role="alert" className="inline-flex flex-wrap items-center justify-center gap-2">{error} <Button type="button" variant="action" size="sm" onClick={() => void load()}>Tentar novamente</Button></span>}
        {!loading && !error && cursor && <Button type="button" variant="action" size="sm" onClick={() => void load()}>Carregar mais</Button>}
      </li>
    </ul>
  );
}

export function FunnelBoard({ funnel, funnels, columns, params, searches, version, now, sla, interests, entryStageId, readOnly, canAttend }: {
  funnel: Funnel; funnels: { key: string; name: string }[]; columns: Column[]; params: CrmSearchParams; searches: Board["searches"];
  version: string; now: number; sla: CrmSlaLimits; interests: { value: string; label: string }[];
  /** Etapa de entrada do CRM; `null` esconde o cadastro de contato. */
  entryStageId: string | null; readOnly: boolean; canAttend: boolean;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [clock, setClock] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [last, setLast] = useState<FunnelMoved | null>(null);
  const [departure, setDeparture] = useState<CardDeparture | null>(null);
  const dragged = useRef<FunnelCard | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const { panning, handlers } = useBoardPan();
  const close = useCallback(() => setDialog(null), []);
  const stage = (id: string) => funnel.stages.find((item) => item.id === id);

  /** Depois de mover: guarda para desfazer e, ao ganhar a avaliação, oferece abrir o tratamento. */
  const moved = (result: FunnelMoved) => {
    setDeparture({ id: result.card.id, from: result.from });
    setLast(result);
    if (result.funnel === "first_visit" && result.column === "starting_treatment" && funnels.some(({ key }) => key === "treatment")) {
      setDialog({ kind: "new", card: result.card, funnel: "treatment", previous: result.card.id, heading: "Abrir o tratamento?",
        suggestion: result.card.title === "Primeira avaliação" ? "Tratamento" : result.card.title });
    }
  };

  const [state, submit, pending] = useActionState(async (previous: ActionResult | null, request: { card: FunnelCard; to: string; undo?: boolean }) => {
    const data = new FormData();
    data.set("opportunityId", request.card.id);
    data.set("fromStageId", request.card.stageId);
    data.set("stageId", request.to);
    const result = await moveFunnelCard(previous, data);
    if (result.ok && result.moved) {
      if (request.undo) {
        setDeparture({ id: request.card.id, from: request.card.stageId });
        setLast(null);
        return { ok: true as const, info: "Movimentação desfeita." };
      }
      moved({ ...result.moved, card: request.card, from: request.card.stageId, to: request.to });
    }
    return result;
  }, null);
  useActionToast(state, pending, { entity: "lead", action: "update" });
  useCrmLiveRefresh(version, Boolean(params.lead || dialog || dragging || pending || loadingMore));
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const current = Math.max(now, clock);

  function go(card: FunnelCard, to: string, undo = false) {
    // Parar pede motivo e data: abre o diálogo já com o destino.
    if (stage(to)?.outcome === "lost") return setDialog({ kind: "move", card, to });
    startTransition(() => submit({ card, to, undo }));
  }

  function endDrag() {
    dragged.current = null;
    setDragging(null);
    setHover(null);
  }

  return (
    <>
      {!readOnly && last && (
        <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 rounded-surface border border-ink/10 bg-ink/[0.03] px-3 py-2 text-sm panel:border-white/10 panel:bg-white/[0.04]">
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">{last.card.name}: {stage(last.from)?.name} → {stage(last.to)?.name}</p>
          <Button type="button" variant="action" size="sm" disabled={pending}
            onClick={() => go({ ...last.card, stageId: last.to }, last.from, true)}><Undo2 size={14} aria-hidden />Desfazer</Button>
          <Button type="button" variant="action" size="icon" aria-label="Fechar aviso" onClick={() => setLast(null)}><X size={14} aria-hidden /></Button>
        </div>
      )}
      <div ref={board} data-crm-board aria-label={`Quadro do funil ${funnel.name}`} {...handlers}
        className={`w-full min-w-0 max-w-full rounded-surface max-md:flex max-md:flex-col max-md:gap-3 md:flex md:flex-1 md:min-h-0 md:items-stretch md:gap-3 md:overflow-x-auto md:overflow-y-hidden md:pb-2 ${panning ? "cursor-grabbing select-none" : "md:cursor-grab"}`}>
        {columns.map((column) => (
          <section key={column.id} data-crm-column={column.id} aria-labelledby={`funnel-column-${column.id}`}
            className={`flex min-h-0 min-w-0 flex-col rounded-surface border px-3 py-3 md:h-full md:w-[clamp(15rem,21vw,19rem)] md:shrink-0 ${hover === column.id ? "border-signal bg-signal/10" : "border-ink/10 bg-ink/[0.03] panel:border-white/10 panel:bg-white/[0.04]"}`}
            onDragOver={(event) => {
              if (!dragged.current || dragged.current.stageId === column.id || pending) return;
              event.preventDefault();
              setHover(column.id);
            }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(null); }}
            onDrop={(event) => {
              const card = dragged.current;
              if (!card) return;
              event.preventDefault();
              endDrag();
              if (card.stageId !== column.id && !pending) go(card, column.id);
            }}>
            <div className="mb-2 flex shrink-0 items-start justify-between gap-2">
              <h2 id={`funnel-column-${column.id}`} className="flex min-w-0 items-center gap-2 break-words text-sm font-semibold">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: column.color ?? "currentColor" }} />{column.name}
              </h2>
              <span className="rounded-control bg-ink/5 px-2 py-1 text-xs tabular-nums panel:bg-white/10" aria-label={`${column.total} oportunidades`}>{column.total.toLocaleString("pt-BR")}</span>
            </div>
            <CrmLiveSearch params={params} term={searches.columns[column.id] ?? ""} name={`q_${column.id}`}
              label={`Buscar em ${column.name}`} placeholder="Buscar nesta etapa" className="mb-2 shrink-0" inputClassName="h-8 text-xs" />
            <ColumnList key={`${column.id}:${column.cards.map(({ id }) => id).join(",")}`} column={column} params={params} departure={departure} onBusy={setLoadingMore}>
              {(cards) => cards.length === 0 ? (
                <li className="py-4 text-sm text-neutral panel:text-white/55">Ninguém nesta etapa.</li>
              ) : cards.map((card) => (
                <li key={card.id} data-crm-card={card.id} draggable={!pending && !readOnly}
                  className={`min-w-0 shrink-0 rounded-control border border-ink/10 bg-white p-3 transition-colors hover:border-signal/60 panel:border-white/10 panel:bg-ink ${dragging === card.id ? "opacity-45" : ""}`}
                  onDragStart={(event) => {
                    dragged.current = card;
                    setDragging(card.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", card.id);
                  }} onDragEnd={endDrag}>
                  <div className="flex items-start gap-2">
                    {!readOnly && <GripVertical size={15} className="mt-0.5 hidden shrink-0 cursor-grab text-neutral md:block" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <Link href={crmBoardHref(params, { lead: card.leadId, antes: null })} prefetch={false} draggable={false}
                        className="block text-sm font-medium text-ink [overflow-wrap:anywhere] hover:underline panel:text-white">{card.name}</Link>
                      <p className="mt-1 text-xs text-neutral panel:text-white/60">{card.phone}</p>
                    </div>
                  </div>
                  <p className="mt-2 text-xs [overflow-wrap:anywhere]">
                    {card.title}{card.valueCents !== null && <span className="font-mono"> · {formatBRL(card.valueCents)}</span>}
                  </p>
                  <p className="mt-1 text-xs text-neutral panel:text-white/60">{card.origin} · {since(card.stageSince, current)}</p>
                  {card.lossReason && <p className="mt-1 text-xs text-neutral panel:text-white/60">Motivo: {LOSS_REASON_LABELS[card.lossReason]}</p>}
                  {card.responsible && <p className="mt-1 text-xs [overflow-wrap:anywhere]"><span className="text-neutral panel:text-white/55">Responsável: </span>{card.responsible}</p>}
                  <Attendance card={card} column={column} now={current} sla={sla} canAttend={canAttend} />
                  {card.tags.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-1" aria-label="Etiquetas">
                      {card.tags.map((tag) => <li key={tag.id} className="min-w-0 rounded-control bg-ink/5 px-2 py-0.5 text-xs [overflow-wrap:anywhere] panel:bg-white/10">{tag.name}</li>)}
                    </ul>
                  )}
                  {!readOnly && (
                    <div className="mt-2 flex justify-end gap-1">
                      <Button type="button" variant="action" size="icon" disabled={pending} aria-label={`Mover ${card.name}`} title="Mover"
                        onClick={() => setDialog({ kind: "move", card })}><ArrowLeftRight size={15} aria-hidden /></Button>
                      <Button type="button" variant="action" size="icon" disabled={pending} aria-label={`Editar a oportunidade de ${card.name}`} title="Editar oportunidade"
                        onClick={() => setDialog({ kind: "edit", card })}><Pencil size={15} aria-hidden /></Button>
                      <Button type="button" variant="action" size="icon" disabled={pending} aria-label={`Excluir ${card.name}`} title="Excluir contato"
                        onClick={() => setDialog({ kind: "delete", card })}><Trash2 size={15} aria-hidden /></Button>
                    </div>
                  )}
                </li>
              ))}
            </ColumnList>
            {!readOnly && entryStageId && column.systemKey === "new_interest" && (
              <Button type="button" variant="action" size="sm" onClick={() => setDialog({ kind: "contact" })}
                className="mt-3 w-full shrink-0 justify-center border border-dashed border-signal/60 panel:border-signal/60">
                <Plus size={15} aria-hidden />Adicionar contato
              </Button>
            )}
          </section>
        ))}
      </div>
      {dialog?.kind === "move" && <MoveDialog key={`${dialog.card.id}:${dialog.to ?? ""}`} card={dialog.card} to={dialog.to} stages={funnel.stages}
        close={() => setDialog((open) => open?.kind === "move" ? null : open)} onMoved={moved} />}
      {dialog?.kind === "edit" && <EditOpportunityDialog card={dialog.card} interests={interests} close={close}
        openAnother={() => setDialog({ kind: "new", card: dialog.card, funnel: funnel.key, suggestion: "", heading: "Nova oportunidade" })} />}
      {dialog?.kind === "new" && <NewOpportunityDialog card={dialog.card} funnels={funnels} funnelKey={dialog.funnel}
        suggestion={dialog.suggestion} previous={dialog.previous} heading={dialog.heading} close={close} />}
      {dialog?.kind === "contact" && entryStageId && <CrmLeadCreateDialog defaultStageId={entryStageId} close={close}
        stages={[{ id: entryStageId, name: "Novo interesse", kind: "new" }]} />}
      {dialog?.kind === "delete" && <CrmLeadDeleteDialog lead={{ id: dialog.card.leadId, name: dialog.card.name }} close={close} />}
    </>
  );
}
