"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { CalendarCheck, CalendarOff, MessageCircle, Plus } from "lucide-react";
import { readSimulation, RecessSimulation, type SimulationSession } from "./RecessSimulation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast } from "@/components/ui/toast";
import { useUnsavedChanges, useUnsavedNavigation } from "@/components/ui/unsaved-changes";
import {
  activeRecessSummary, previewNotice, type RecessTemplate, RECESS_MODES, recessRange, recessStatus, type Recess, type RecessBook, type RecessFields,
} from "@/modules/agent-engine/recesses";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import { loadReminderTemplatesAction, saveAgentRecess } from "./schedule-actions";
import type { Result } from "./agent-guard";
import { SaveBar } from "./SaveBar";

const empty: RecessFields = { name: "", start: "", end: "", message: "", instructions: "", mode: "pause" };
const hints = {
  pause: "Durante o recesso, até quem quer reservar para depois precisa esperar o retorno. As datas do recesso ficam bloqueadas desde já.",
  outside: "Durante o recesso, o cliente já pode marcar ou remarcar para depois da volta. Só as datas do recesso ficam bloqueadas.",
  normal: "O agente continua seguindo as regras habituais da agenda.",
};

export function RecessSettings({ agentId, agentName, book, today, timezone }: {
  agentId: string; agentName: string; book: RecessBook | null; today: string; timezone: string;
}) {
  const items = book?.items ?? [];
  const [editing, setEditing] = useState<Recess | "new" | null>(items.length ? null : "new");
  const [draft, setDraft] = useState(empty);
  const [models, setModels] = useState<BroadcastTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [modelError, setModelError] = useState("");

  async function loadModels() {
    setLoading(true);
    setModelError("");
    setModels([]);
    try {
      const result = await loadReminderTemplatesAction();
      if (!result.ok) return setModelError(result.error);
      const compatible = result.templates.filter(t => !t.mediaFormat && !t.buttons?.length);
      setModels(compatible);
      if (!compatible.length) setModelError("Nenhum modelo de texto aprovado sem mídia ou botões.");
    } catch {
      setModelError("Falha ao carregar os modelos. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  function choose(template: RecessTemplate) {
    setDraft({ ...draft, template, message: previewNotice(template) });
  }
  const storageKey = "recess-simulation:" + agentId;
  const [session, setSession] = useState<SimulationSession | null>(null);
  const updateSession = useCallback((value: SimulationSession | null) => {
    setSession(value);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch { /* A sessão continua em memória. */ }
  }, [storageKey]);
  useEffect(() => {
    const timer = window.setTimeout(() => setSession(readSimulation(storageKey, book?.items ?? [], today)), 0);
    return () => window.clearTimeout(timer);
  }, [storageKey, book, today]);
  const [simulationId, setSimulationId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  const confirmNavigation = useUnsavedNavigation();
  const existing = editing && editing !== "new" ? editing : null;
  const dirty = !!editing && JSON.stringify(draft) !== JSON.stringify(existing ?? empty);
  useActionToast(result, pending, { entity: "recesso" });
  useUnsavedChanges(dirty || pending, "Recessos", root, save);

  function open(item: Recess | "new" | null) {
    setSimulationId(null);
    setModelError("");
    setModels([]);
    setEditing(item);
    setDraft(item && item !== "new" ? item : empty);
    setCancelId(null);
  }

  function save(cancel?: string) {
    if (pending) return;
    if (!cancel && draft.template?.values.some(value => !value.trim())) {
      setResult({ ok: false, error: "Preencha todas as variáveis do modelo." });
      return;
    }
    start(async () => {
      try {
        const response = await saveAgentRecess(agentId, book?.revision ?? null, cancel ?? existing?.id ?? null,
          cancel ? { action: "cancel" } : { action: "save", fields: draft });
        setResult(response);
        if (response.ok) {
          if (session && (cancel ?? existing?.id) === session.itemId) updateSession(null);
          open(null);
        }
      } catch {
        setResult({ ok: false, error: "Não foi possível salvar o recesso. Tente novamente." });
      }
    });
  }

  function list(rows: Recess[]) {
    return rows.map(item => {
      const status = recessStatus(item, today);
      return <div key={item.id} className="mt-4 flex flex-wrap items-start gap-3">
        <details style={{ margin: 0 }} className="agent-extra min-w-0 flex-[1_1_15rem] [overflow-wrap:anywhere]">
          <summary>
            <span>{item.name || "Recesso"} · {status}<small className="block">{recessRange(item)}</small></span>
          </summary>
          <div className="agent-info-row">
            <h4>{RECESS_MODES[item.mode]}</h4>
            <p className="whitespace-pre-wrap"><strong>Aviso ao contato{item.template ? " · " + item.template.name : ""}</strong>{"\n"}{item.message || "Sem aviso"}</p>
            <p className="whitespace-pre-wrap"><strong>Orientações ao agente</strong>{"\n"}{item.instructions || "Sem orientações extras"}</p>
          </div>
          {!item.canceled && item.end >= today && <div className="mt-3 flex flex-wrap items-center gap-2">
            {cancelId === item.id ? <>
              <p className="agent-help w-full">Cancelar este recesso? Ele ficará no histórico e deixará de valer imediatamente.</p>
              <Button size="sm" variant="destructive" disabled={pending} onClick={() => save(item.id)}>Confirmar cancelamento</Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setCancelId(null)}>Voltar</Button>
            </> : <>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => open(item)}>Editar</Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setCancelId(item.id)}>Cancelar recesso</Button>
            </>}
          </div>}
        </details>
        {!session && !item.canceled && item.end >= today && cancelId !== item.id && (
          <Button type="button" className="mt-2" size="sm" variant="outline" disabled={pending}
            aria-label={`Simular este recesso · ${item.name || recessRange(item)}`}
            onClick={() => {
              setCancelId(null);
              setSimulationId(item.id);
            }}>
            <MessageCircle size={15} />Simular este recesso
          </Button>
        )}
      </div>;
    });
  }

  const upcoming = items.filter(item => !item.canceled && item.end >= today);
  const past = items.filter(item => item.canceled || item.end < today).reverse();
  const active = activeRecessSummary(upcoming, today);
  const simulated = upcoming.find(item => item.id === (session?.itemId ?? simulationId));
  const expanded = simulated && simulationId === simulated.id;
  return <div ref={root} className="agent-persona-form">
    {active && <aside role="status" className="flex flex-wrap items-center gap-4 rounded-2xl border border-[var(--tenant-line)] bg-gradient-to-r from-[var(--tenant-nav-selected)] to-[var(--tenant-surface)] px-5 py-4 shadow-sm">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--tenant-surface)] text-[var(--tenant-nav-accent)] shadow-sm">
        <CalendarOff size={22} aria-hidden />
      </span>
      <div className="min-w-0 flex-[1_1_15rem]">
        <strong className="flex items-center gap-2 text-base font-semibold">
          <span className="size-2 rounded-full bg-[var(--tenant-nav-accent)]" />Recesso em andamento
        </strong>
        <p className="mt-1 text-sm [overflow-wrap:anywhere]">{active.name && <>{active.name} · </>}{active.rule}</p>
      </div>
      <span className="inline-flex items-center gap-2 rounded-full bg-[var(--tenant-surface)] px-3 py-2 text-sm font-medium shadow-sm">
        <CalendarCheck size={16} aria-hidden />Retorno em {active.returnDate}
      </span>
    </aside>}
    {simulated && <RecessSimulation key={simulated.id} item={simulated} today={today} timezone={timezone}
      agentId={agentId} agentName={agentName} onBack={() => open(null)} minimized={!expanded}
      session={session} onSession={updateSession}
      onResume={() => confirmNavigation(() => { open(null); setSimulationId(simulated.id); })} />}
    {expanded ? null : !editing ? <>
      <section className="agent-form-section">
        <div className="knowledge-list-title flex-wrap">
          <h3>Recessos salvos</h3>
          <Button variant="outline" disabled={pending} onClick={() => open("new")}><Plus size={15} />Novo recesso</Button>
        </div>
        {upcoming.length ? list(upcoming) : <p className="agent-help">Nenhum recesso em andamento ou programado.</p>}
      </section>
      {past.length > 0 && <section className="agent-form-section"><h3>Histórico</h3>{list(past)}</section>}
    </> : <>
      <fieldset disabled={pending} className="agent-form-section min-w-0">
        <div className="knowledge-list-title flex-wrap">
          <h3>{existing ? "Editar recesso" : "Novo recesso"}</h3>
          {items.length > 0 && <Button variant="ghost" size="sm" onClick={() => confirmNavigation(() => open(null))}>Voltar à lista</Button>}
        </div>
        <label className="agent-form-field mt-5"><span>Nome do recesso (opcional)</span>
          <Input placeholder="Ex. Férias coletivas" maxLength={80} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <div className="agent-fields-grid">
          <label className="agent-form-field"><span>Início</span>
            <Input type="date" required value={draft.start} onChange={e => setDraft({ ...draft, start: e.target.value, end: draft.end || e.target.value })} />
          </label>
          <label className="agent-form-field"><span>Fim</span>
            <Input type="date" required min={draft.start > today ? draft.start : today} value={draft.end} onChange={e => setDraft({ ...draft, end: e.target.value })} />
          </label>
        </div>
        <p className="agent-help">Inclui o primeiro e o último dia no fuso {timezone}. Para um único dia, use a mesma data.</p>
        <div className="agent-form-field">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Aviso ao contato (opcional)</span>
            <Button type="button" size="sm" variant="outline" disabled={loading || pending} onClick={loadModels}>
              {loading ? "Carregando…" : "Carregar modelos da Meta"}
            </Button>
          </div>
          {modelError && <p role="alert" className="agent-help">{modelError}</p>}
          {models.length > 0 && <SelectMenu label="Modelo aprovado" value={draft.template?.id ?? ""}
            options={[{ value: "", label: "Escrever mensagem" }, ...models.map(t => ({ value: t.id, label: t.name + " · " + t.language }))]}
            onChange={id => {
              const model = models.find(t => t.id === id);
              if (model) choose({ ...model, values: Array(model.parameterCount).fill("") });
              else setDraft({ ...draft, template: undefined });
            }} />}
          {draft.template && <>
            <div className="flex flex-wrap items-center justify-between">
              <strong>{draft.template.name} · {draft.template.language}</strong>
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft({ ...draft, template: undefined })}>Usar como texto livre</Button>
            </div>
            <p className="agent-help whitespace-pre-wrap">{draft.template.body}</p>
            {draft.template.values.map((value, i) => <label key={i}>Variável {"{{" + (i + 1) + "}}"} (igual para todos)
              <Input required maxLength={200} value={value} onChange={event => {
                const template = draft.template!;
                choose({ ...template, values: template.values.map((v, j) => j === i ? event.target.value : v) });
              }} />
            </label>)}
            <p className="agent-help">Prévia · A Meta envia o modelo oficial. O QR Code envia o mesmo aviso em texto.</p>
          </>}
          <Textarea aria-label="Aviso ao contato" readOnly={!!draft.template} rows={3} maxLength={1000} value={draft.message} placeholder="Estamos em recesso até 5 de janeiro. Voltamos no dia 6!"
            onChange={e => setDraft({ ...draft, message: e.target.value })} />
          <small className="agent-help">O aviso acompanha a primeira resposta do agente em cada conversa durante o período. Use modelos de texto sem mídia nem botões.</small>
        </div>
        <div className="agent-form-field">
          <span id="recess-mode">Agendamentos</span>
          <SelectMenu label="Agendamentos" labelledBy="recess-mode" value={draft.mode}
            options={Object.entries(RECESS_MODES).map(([value, label]) => ({ value, label }))}
            onChange={value => setDraft({ ...draft, mode: value as RecessFields["mode"] })} />
          <p className="agent-help">{hints[draft.mode]} Consultas já marcadas e lembretes são mantidos.</p>
        </div>
        <label className="agent-form-field"><span>Orientações ao agente (opcional)</span>
          <Textarea rows={3} maxLength={1000} value={draft.instructions} placeholder="Tire dúvidas e peça o melhor horário para a equipe retornar após o recesso."
            onChange={e => setDraft({ ...draft, instructions: e.target.value })} />
        </label>
      </fieldset>
      <SaveBar dirty={dirty} pending={pending} onSave={() => save()} label="Salvar recesso" />
    </>}
  </div>;
}
