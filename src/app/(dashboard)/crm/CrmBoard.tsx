"use client";

import { startTransition, useActionState, useCallback, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, GripVertical, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { useActionToast } from "@/components/ui/toast";
import type { ActionResult } from "@/components/ui/toast/types";
import type { CrmBoardCard, getCrmBoard } from "@/modules/crm/board";
import { crmBoardHref, type CrmSearchParams } from "@/modules/crm/board-filters";
import { CRM_LOSS_NOTE_LIMIT } from "@/modules/crm/limits";
import {
  EMPTY_CRM_HISTORY, crmReplayRoute, recordCrmMove, settleCrmReplay,
  type CrmMoveDirection, type CrmMoveHistory, type CrmMoveStep,
} from "@/modules/crm/move-history";
import { crmSlaLabel, crmSlaLevel, crmWaitMinutes, type CrmSlaLevel, type CrmSlaLimits } from "@/modules/crm/sla";
import { loadMoreCrmCards, moveCrmCard } from "./actions";
import { focusCrmCard } from "./card-focus";
import { CrmLiveSearch } from "./CrmLiveSearch";
import { CrmLeadCreateDialog } from "./CrmLeadCreateDialog";
import { CrmLeadDeleteDialog } from "./CrmLeadDeleteDialog";
import { CrmUndoBar } from "./CrmUndoBar";
import { useCrmLiveRefresh } from "./useCrmLiveRefresh";
import { useCrmShortcuts } from "./useCrmShortcuts";

type Board = Awaited<ReturnType<typeof getCrmBoard>>;
type Stage = Board["pipeline"]["stages"][number];
type Replay = { step: CrmMoveStep<CrmBoardCard>; direction: CrmMoveDirection };
/** `follow`: o diálogo foi aberto pelo teclado, e o foco acompanha o card até a etapa nova. */
type Move = { card: CrmBoardCard; to?: string; replay?: Replay; follow?: boolean };
type MoveSubmit = { data: FormData; card: CrmBoardCard; replay?: Replay; follow?: boolean };
type LossReason = { key: string; label: string };

function timeInStage(value: string | null, now: number) {
  if (!value) return "Tempo na etapa indisponível";
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60_000));
  if (minutes < 1) return "Há menos de 1 min";
  if (minutes < 60) return `Há ${minutes} min`;
  if (minutes < 1440) return `Há ${Math.floor(minutes / 60)} h`;
  return `Há ${Math.floor(minutes / 1440)} d`;
}

const slaTone: Record<CrmSlaLevel, string> = {
  ok: "border-success/40 bg-success/10 text-ink panel:text-white",
  alert: "border-warn/50 bg-warn/15 text-ink panel:text-white",
  late: "border-danger/50 bg-danger/10 text-danger panel:text-white",
  unknown: "border-ink/15 bg-ink/5 text-neutral panel:border-white/15 panel:bg-white/10 panel:text-white/70",
};

function SlaBadge({ since, now, limits }: { since: string | null; now: number; limits: CrmSlaLimits }) {
  const minutes = crmWaitMinutes(since, now);
  const level = crmSlaLevel(minutes, limits);
  return (
    <p data-crm-sla={level} className={`mt-2 inline-flex max-w-full items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs [overflow-wrap:anywhere] ${slaTone[level]}`}>
      <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${level === "ok" ? "bg-success" : level === "alert" ? "bg-warn" : level === "late" ? "bg-danger" : "bg-neutral"}`} />
      {crmSlaLabel(minutes, limits)}
    </p>
  );
}

/**
 * Lista de uma coluna com carregamento sob demanda. O primeiro lote vem do
 * servidor junto do quadro; os seguintes saem quando o fim da lista aparece.
 * O pulso do quadro fica pausado enquanto há uma carga em voo (`onBusy`) para
 * não trocar a base no meio da leitura.
 */
function ColumnCardList({ column, params, onBusy, children }: {
  column: Board["columns"][number]; params: CrmSearchParams; onBusy: (busy: boolean) => void;
  children: (cards: CrmBoardCard[]) => ReactNode;
}) {
  const [extra, setExtra] = useState<CrmBoardCard[]>([]);
  const [cursor, setCursor] = useState(column.cursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const sentinel = useRef<HTMLLIElement>(null);
  const busy = useRef(false);

  // O remount pela `key` do quadro já descarta os lotes quando o primeiro lote
  // muda (filtro, busca ou atualização do quadro). Só avisamos se uma carga
  // ficou pelo caminho quando a coluna sai da tela.
  useEffect(() => () => onBusy(false), [onBusy]);

  const load = useCallback(async () => {
    if (busy.current || !cursor) return;
    busy.current = true;
    setLoading(true);
    setError("");
    onBusy(true);
    try {
      const result = await loadMoreCrmCards(params, column.id, cursor);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const known = new Set([...column.cards, ...extra].map(({ id }) => id));
      const fresh = result.cards.filter(({ id }) => !known.has(id));
      setExtra((current) => [...current, ...fresh]);
      setCursor(result.cursor);
    } finally {
      busy.current = false;
      setLoading(false);
      onBusy(false);
    }
  }, [column.id, column.cards, extra, cursor, params, onBusy]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !cursor || loading) return;
    // `root: null` cobre tanto a lista que rola sozinha no desktop quanto a
    // rolagem da página no celular.
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) void load();
    }, { rootMargin: "240px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [cursor, loading, load]);

  const cards = [...column.cards, ...extra];
  return (
    <ul className={`flex min-h-0 flex-col gap-2 ${cards.length ? "md:flex-1 md:overflow-y-auto md:overscroll-contain md:pr-1" : "md:flex-1"}`}>
      {children(cards)}
      <li ref={sentinel} className="shrink-0 pt-1 text-center text-xs text-neutral panel:text-white/55">
        {loading && <span className="inline-flex items-center gap-1.5"><LoaderCircle size={13} aria-hidden className="animate-spin" />Carregando mais leads…</span>}
        {!loading && error && <span role="alert" className="inline-flex flex-wrap items-center justify-center gap-2">{error} <Button type="button" variant="action" size="sm" onClick={() => void load()}>Tentar novamente</Button></span>}
        {!loading && !error && cursor && <Button type="button" variant="action" size="sm" onClick={() => void load()}>Carregar mais leads</Button>}
      </li>
    </ul>
  );
}

export function CrmBoard({ columns, stages, lossReasons, params, searches, version, now, sla, readOnly = false }: {
  columns: Board["columns"]; stages: Stage[]; lossReasons: LossReason[]; params: CrmSearchParams; searches: Board["searches"]; version: string; now: number;
  /** Prazos da conta (CRM-10): as cores do selo seguem os mesmos limites dos avisos. */
  sla: CrmSlaLimits;
  /** SEG-05: papel que só vê o CRM. Sem arrastar, mover, excluir nem adicionar; o servidor recusa do mesmo jeito. */
  readOnly?: boolean;
}) {
  const [move, setMove] = useState<Move | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [clock, setClock] = useState(0);
  const [createAt, setCreateAt] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CrmBoardCard | null>(null);
  const dragged = useRef<CrmBoardCard | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const pan = useRef<{ pointerId: number; x: number; left: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [history, setHistory] = useState<CrmMoveHistory<CrmBoardCard>>(EMPTY_CRM_HISTORY);
  const follow = useRef<{ cardId: string; stageId: string } | null>(null);
  const [state, submit, pending] = useActionState(async (previous: ActionResult | null, request: MoveSubmit): Promise<ActionResult | null> => {
    const { data, card, replay: replayed } = request;
    const result = await moveCrmCard(previous, data);
    const to = String(data.get("stageId"));
    if (result.ok) setMove(null);
    if (result.moved && request.follow) follow.current = { cardId: card.id, stageId: to };
    if (replayed) {
      // Falha de rede ou de sessão mantém o passo disponível.
      if (result.ok || result.stale) setHistory((current) => settleCrmReplay(current, replayed.step, replayed.direction, Boolean(result.moved)));
      return result.moved ? { ...result, info: replayed.direction === "undo" ? "Movimentação desfeita." : "Movimentação refeita." } : result;
    }
    if (result.moved && card.stageId) {
      const step = { card, from: card.stageId, to };
      setHistory((current) => recordCrmMove(current, step));
    }
    return result;
  }, null);
  const undoable = history.done.at(-1);
  const redoable = history.undone.at(-1);
  const reverted = Boolean(redoable) && (history.reverted || !undoable);
  const latest = reverted ? redoable : undoable;
  const stageName = (id: string) => stages.find((stage) => stage.id === id)?.name ?? "outra etapa";
  // Depois de mover pelo teclado, o foco volta para o card na coluna de destino.
  useEffect(() => {
    const target = follow.current;
    if (!target || pending) return;
    follow.current = null;
    board.current?.querySelector<HTMLElement>(`[data-crm-column="${target.stageId}"] [data-crm-card="${target.cardId}"] a`)?.focus();
  });
  useActionToast(state, pending, { entity: "lead", action: "update" });
  useCrmLiveRefresh(version, Boolean(params.lead || move || dragging || pending || createAt || deleting || loadingMore));
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  function endDrag() {
    dragged.current = null;
    setDragging(null);
    setHover(null);
  }

  /**
   * Rolar o quadro arrastando o fundo com o mouse (como na agenda do Clinicorp).
   * Só começa fora de card, link e botão: arrastar um card continua sendo mover
   * o lead, e clicar num controle continua sendo clicar.
   */
  function startPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (!target || target.closest("[data-crm-card], a, button, input, textarea, select, summary, [role='button']")) return;
    const el = board.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    pan.current = { pointerId: event.pointerId, x: event.clientX, left: el.scrollLeft };
    el.setPointerCapture(event.pointerId);
    setPanning(true);
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>) {
    const current = pan.current;
    const el = board.current;
    if (!current || !el || current.pointerId !== event.pointerId) return;
    event.preventDefault();
    el.scrollLeft = current.left - (event.clientX - current.x);
  }

  function endPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (pan.current?.pointerId !== event.pointerId) return;
    pan.current = null;
    setPanning(false);
    const el = board.current;
    if (el?.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
  }

  function drop(stage: Stage) {
    const card = dragged.current;
    endDrag();
    if (readOnly || !card?.stageId || card.stageId === stage.id || pending) return;
    if (stage.kind === "lost") {
      setMove({ card, to: stage.id });
      return;
    }
    send(card, stage.id);
  }

  function send(card: CrmBoardCard, to: string, replayed?: Replay) {
    const data = new FormData();
    data.set("leadId", card.id);
    data.set("fromStageId", card.stageId ?? "");
    data.set("stageId", to);
    startTransition(() => submit({ data, card, replay: replayed }));
  }

  function replay(direction: CrmMoveDirection) {
    const step = direction === "undo" ? undoable : redoable;
    if (readOnly || !step || pending) return;
    const route = crmReplayRoute(step, direction);
    const card = { ...step.card, stageId: route.from };
    // Entrar em Perdido exige motivo e justificativa de novo: abre o diálogo já com o destino.
    if (stages.some(({ id, kind }) => id === route.to && kind === "lost")) {
      setMove({ card, to: route.to, replay: { step, direction } });
      return;
    }
    send(card, route.to, { step, direction });
  }

  useCrmShortcuts((shortcut, event) => {
    const card = event.target instanceof Element ? event.target.closest("[data-crm-card]") : null;
    if (shortcut === "up" || shortcut === "down" || shortcut === "left" || shortcut === "right") {
      // Fora de um card, as setas só servem para entrar no quadro; o resto continua rolando a tela.
      if ((card || event.target === document.body) && focusCrmCard(board.current, card, shortcut)) event.preventDefault();
      return;
    }
    if (readOnly) return;
    if (shortcut === "undo" || shortcut === "redo") {
      if (!(shortcut === "undo" ? undoable : redoable)) return;
      event.preventDefault();
      // Tecla segurada não desfaz em série.
      if (!event.repeat) replay(shortcut);
    } else if (shortcut === "move" || shortcut === "remove") {
      // Os botões do próprio card, para valer o mesmo bloqueio e a mesma confirmação.
      const button = card?.querySelector<HTMLButtonElement>(`[data-crm-action="${shortcut}"]`);
      if (!button || event.repeat) return;
      event.preventDefault();
      button.click();
    } else if (shortcut === "create") {
      const stageId = card?.closest<HTMLElement>("[data-crm-column]")?.dataset.crmColumn;
      const creatable = columns.filter(({ kind }) => kind !== "lost");
      const target = creatable.find(({ id }) => id === stageId) ?? creatable[0];
      if (!target || pending || event.repeat) return;
      event.preventDefault();
      setCreateAt(target.id);
    }
  });

  return (
    <>
      {!readOnly && latest && (
        <CrmUndoBar name={latest.card.name} href={crmBoardHref(params, { lead: latest.card.id })}
          from={stageName(latest.from)} to={stageName(latest.to)} reverted={reverted}
          undoName={undoable?.card.name} redoName={redoable?.card.name} pending={pending}
          onUndo={() => replay("undo")} onRedo={() => replay("redo")} onDismiss={() => setHistory(EMPTY_CRM_HISTORY)} />
      )}
      <div ref={board} data-crm-board aria-label="Quadro de leads"
        onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
        className={`w-full min-w-0 max-w-full rounded-surface md:flex md:flex-1 md:min-h-0 md:items-stretch md:gap-3 md:overflow-x-auto md:overflow-y-hidden md:pb-2 ${
          panning ? "cursor-grabbing select-none" : "md:cursor-grab"
        }`}>
        {columns.map((column, index) => (
          <section key={column.id} data-crm-column={column.id} className={`${index ? "hidden md:flex" : "flex"} min-h-0 min-w-0 flex-col rounded-surface border px-3 py-3 md:h-full md:w-[clamp(15rem,21vw,19rem)] md:shrink-0 ${
            hover === column.id ? "border-signal bg-signal/10" : "border-ink/10 bg-ink/[0.03] panel:border-white/10 panel:bg-white/[0.04]"
          }`} aria-labelledby={`crm-column-${column.id}`} onDragOver={(event) => {
            if (!dragged.current || dragged.current.stageId === column.id || pending) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setHover(column.id);
          }} onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHover(null);
          }} onDrop={(event) => {
            if (!dragged.current) return;
            event.preventDefault();
            drop(column);
          }}>
            <div className="mb-2 flex shrink-0 items-start justify-between gap-2">
              <h2 id={`crm-column-${column.id}`} className="min-w-0 break-words text-sm font-semibold">{column.name}</h2>
              <span className="rounded-control bg-ink/5 px-2 py-1 text-xs tabular-nums panel:bg-white/10" aria-label={`${column.total} leads`}>{column.total.toLocaleString("pt-BR")}</span>
            </div>
            <CrmLiveSearch params={params} term={searches.columns[column.id] ?? ""} name={`q_${column.id}`}
              label={`Buscar em ${column.name}`} placeholder="Buscar nesta etapa"
              className="mb-2 shrink-0" inputClassName="h-8 text-xs" />
            <ColumnCardList key={`${column.id}:${column.cards.map(({ id }) => id).join(",")}`}
              column={column} params={params} onBusy={setLoadingMore}>
              {(cards) => cards.length === 0 ? (
                <li className="py-4 text-sm text-neutral panel:text-white/55">Nenhum lead nesta etapa.</li>
              ) : cards.map((card) => (
                <li key={card.id} data-crm-card={card.id} draggable={!pending && !readOnly} className={`min-w-0 shrink-0 rounded-control border border-ink/10 bg-white p-3 transition-colors hover:border-signal/60 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-inset has-[a:focus-visible]:ring-signal panel:border-white/10 panel:bg-ink panel:hover:border-signal/60 ${dragging === card.id ? "opacity-45" : ""}`}
                  onDragStart={(event) => {
                    dragged.current = card;
                    setDragging(card.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", card.id);
                  }} onDragEnd={endDrag}>
                  <div className="flex items-start gap-2">
                    {!readOnly && <GripVertical size={15} className="mt-0.5 hidden shrink-0 cursor-grab text-neutral md:block" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <Link href={crmBoardHref(params, { lead: card.id })} prefetch={false} draggable={false}
                        className="block text-sm font-medium text-ink [overflow-wrap:anywhere] hover:underline panel:text-white">{card.name}</Link>
                      <p className="mt-1 text-xs text-neutral panel:text-white/60">{card.phone}</p>
                    </div>
                    {!readOnly && (
                      <div className="flex shrink-0 items-start">
                        {/* `detail === 0`: acionado pelo teclado (Enter, Espaço ou a tecla M). */}
                        <Button type="button" variant="action" size="icon" disabled={pending} aria-label={`Mover ${card.name}`} title="Mover lead (M)" aria-keyshortcuts="M"
                          data-crm-action="move" onClick={(event) => setMove({ card, follow: event.detail === 0 })}>
                          <ArrowLeftRight size={15} aria-hidden />
                        </Button>
                        <Button type="button" variant="action" size="icon" disabled={pending} aria-label={`Excluir ${card.name}`} title="Excluir lead (Delete)" aria-keyshortcuts="Delete"
                          data-crm-action="remove" onClick={() => setDeleting(card)}>
                          <Trash2 size={15} aria-hidden />
                        </Button>
                      </div>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-neutral panel:text-white/60">{card.origin} · {timeInStage(card.stageSince, Math.max(now, clock))}</p>
                  <p className={`mt-1 text-xs [overflow-wrap:anywhere] ${card.assignee.kind === "user" ? "text-ink panel:text-white/85" : "text-neutral panel:text-white/55"}`}>
                    <span className="sr-only">Responsável: </span>{card.assignee.label}
                  </p>
                  {column.kind === "waiting_human" && <SlaBadge since={card.stageSince} now={Math.max(now, clock)} limits={sla} />}
                  {card.tags.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-1" aria-label="Etiquetas">
                      {card.tags.map((tag) => <li key={tag.id} className="min-w-0 rounded-control bg-ink/5 px-2 py-0.5 text-xs [overflow-wrap:anywhere] panel:bg-white/10">{tag.name}</li>)}
                    </ul>
                  )}
                </li>
              ))}
            </ColumnCardList>
            {column.kind !== "lost" && !readOnly && (
              <Button type="button" variant="action" size="sm" disabled={pending} onClick={() => setCreateAt(column.id)}
                className="mt-3 w-full shrink-0 justify-center border border-dashed border-signal/60 panel:border-signal/60">
                <Plus size={15} aria-hidden />Adicionar lead
              </Button>
            )}
          </section>
        ))}
      </div>
      {move && <MoveCardDialog key={`${move.card.id}:${move.to ?? ""}`} move={move} stages={stages} lossReasons={lossReasons}
        close={() => setMove(null)} pending={pending} state={state}
        // Trocar o destino no diálogo de um desfazer/refazer vira uma movimentação nova.
        action={(data) => submit({ data, card: move.card, follow: move.follow, replay: data.get("stageId") === move.to ? move.replay : undefined })} />}
      {createAt && <CrmLeadCreateDialog stages={stages} defaultStageId={createAt} close={() => setCreateAt(null)} />}
      {deleting && <CrmLeadDeleteDialog lead={deleting} close={() => setDeleting(null)} />}
    </>
  );
}

function MoveCardDialog({ move, stages, lossReasons, close, action, pending, state }: {
  move: Move; stages: Stage[]; lossReasons: LossReason[]; close: () => void; action: (data: FormData) => void; pending: boolean; state: ActionResult | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [oldState] = useState(state);
  const [to, setTo] = useState(move.to ?? "");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const lost = stages.find(({ id }) => id === to)?.kind === "lost";
  const selectedReason = lossReasons.some(({ key }) => key === reason) ? reason : "";
  const ready = Boolean(to) && (!lost || Boolean(selectedReason && note.trim()));
  useEffect(() => { ref.current?.showModal(); }, []);

  return (
    <dialog ref={ref} onClose={close} aria-labelledby={title} onCancel={(event) => { if (pending) event.preventDefault(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-surface border border-ink/10 bg-white p-5 text-ink backdrop:bg-ink/70 panel:border-white/15 panel:bg-ink panel:text-white">
      <h2 className="font-display break-words text-lg font-semibold" id={title}>Mover {move.card.name}</h2>
      <form action={action} className="mt-4 space-y-4" onKeyDownCapture={(event) => {
        if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
        // Na captura, antes do `SelectMenu`, que abriria a lista com o Enter.
        event.preventDefault();
        event.stopPropagation();
        if (ready && !pending) event.currentTarget.requestSubmit();
      }}>
        <input type="hidden" name="leadId" value={move.card.id} />
        <input type="hidden" name="fromStageId" value={move.card.stageId ?? ""} />
        <SelectMenu name="stageId" accent="signal" label="Etapa de destino" value={to} onChange={setTo} disabled={pending}
          options={[{ value: "", label: "Escolha a etapa de destino" }, ...stages.filter(({ id }) => id !== move.card.stageId)
            .map(({ id, name }) => ({ value: id, label: name }))]} />
        {lost && (
          <>
            <SelectMenu name="reason" accent="signal" label="Motivo da perda" value={selectedReason} onChange={setReason} disabled={pending}
              options={[{ value: "", label: "Escolha o motivo da perda" }, ...lossReasons.map(({ key, label }) => ({ value: key, label }))]} />
            <Field label="Justificativa da perda" htmlFor={`${title}-note`}>
              <Textarea id={`${title}-note`} name="lossReasonNote" required maxLength={CRM_LOSS_NOTE_LIMIT} readOnly={pending}
                value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
          </>
        )}
        {state !== oldState && <FormFeedback error={state?.error} info={state?.info} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="action" onClick={() => ref.current?.close()} disabled={pending}>Cancelar</Button>
          <Button type="submit" variant={lost ? "destructive" : "cta"} loading={pending} disabled={!ready}
            aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl+Enter">
            {lost ? "Confirmar perda" : "Mover lead"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
