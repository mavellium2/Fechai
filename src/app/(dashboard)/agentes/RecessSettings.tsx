"use client";

import { useRef, useState, useTransition } from "react";
import { MessageCircle, Plus } from "lucide-react";
import { Sandbox } from "../conversas/Sandbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast } from "@/components/ui/toast";
import { useUnsavedChanges, useUnsavedNavigation } from "@/components/ui/unsaved-changes";
import {
  RECESS_MODES, recessRange, recessStatus, type Recess, type RecessBook, type RecessFields,
} from "@/modules/agent-engine/recesses";
import { saveAgentRecess, type Result } from "./actions";
import { SaveBar } from "./SaveBar";

const empty: RecessFields = { name: "", start: "", end: "", message: "", instructions: "", mode: "pause" };
const hints = {
  pause: "O agente não oferece, marca nem remarca horários durante o recesso, mesmo para depois. As datas do recesso também ficam bloqueadas com antecedência.",
  outside: "O agente pode marcar e remarcar durante o recesso, desde que o horário fique fora do período. O bloqueio das datas começa ao salvar.",
  normal: "O agente continua seguindo as regras habituais da agenda.",
};

export function RecessSettings({ agentId, agentName, book, today, timezone }: {
  agentId: string; agentName: string; book: RecessBook | null; today: string; timezone: string;
}) {
  const items = book?.items ?? [];
  const [editing, setEditing] = useState<Recess | "new" | null>(items.length ? null : "new");
  const [draft, setDraft] = useState(empty);
  const [testDate, setTestDate] = useState("");
  const [simulating, setSimulating] = useState(false);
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
    setSimulating(false);
    setTestDate("");
    setEditing(item);
    setDraft(item && item !== "new" ? item : empty);
    setCancelId(null);
  }

  function save(cancel?: string) {
    if (pending) return;
    start(async () => {
      try {
        const response = await saveAgentRecess(agentId, book?.revision ?? null, cancel ?? existing?.id ?? null,
          cancel ? { action: "cancel" } : { action: "save", fields: draft });
        setResult(response);
        if (response.ok) open(null);
      } catch {
        setResult({ ok: false, error: "Não foi possível salvar o recesso. Tente novamente." });
      }
    });
  }

  function list(rows: Recess[]) {
    return rows.map(item => {
      const status = recessStatus(item, today);
      return <details key={item.id} className="agent-extra [overflow-wrap:anywhere]">
        <summary>
          <span>{item.name || "Recesso"} · {status}<small className="block">{recessRange(item)}</small></span>
        </summary>
        <div className="agent-info-row">
          <h4>{RECESS_MODES[item.mode]}</h4>
          <p className="whitespace-pre-wrap"><strong>Aviso ao contato</strong>{"\n"}{item.message || "Sem aviso"}</p>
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
      </details>;
    });
  }

  const upcoming = items.filter(item => !item.canceled && item.end >= today);
  const past = items.filter(item => item.canceled || item.end < today).reverse();
  const date = testDate || upcoming[0]?.start || past.find(item => !item.canceled)?.start || today;
  const simulated = items.find(item => !item.canceled && item.start <= date && date <= item.end);
  return <div ref={root} className="agent-persona-form">
    {simulating ? <section className="agent-form-section">
      <div className="knowledge-list-title flex-wrap">
        <h3>Simular atendimento</h3>
        <Button size="sm" variant="ghost" onClick={() => setSimulating(false)}>Voltar à lista</Button>
      </div>
      <label className="agent-form-field mt-5"><span>Data simulada</span>
        <Input type="date" value={date} min="1000-01-01" max="9999-12-31" onChange={e => setTestDate(e.target.value)} />
      </label>
      <p className="agent-help">O teste usa as 9h no fuso {timezone}. Trocar o dia inicia outra conversa e mantém o atendimento real como está.</p>
      <div className="agent-example">
        <small>{simulated ? simulated.name || "Recesso" : "Fora de recesso"}</small>
        <p>{simulated ? RECESS_MODES[simulated.mode] : "Valem as regras habituais do agente."}</p>
      </div>
      <Sandbox key={date} agentId={agentId} agentName={agentName} simulationDate={date} />
    </section> : !editing ? <>
      <section className="agent-form-section">
        <div className="knowledge-list-title flex-wrap">
          <h3>Recessos salvos</h3>
          <Button variant="outline" disabled={pending} onClick={() => open("new")}><Plus size={15} />Novo recesso</Button>
        </div>
        <Button className="mt-4" variant="outline" disabled={pending} onClick={() => setSimulating(true)}>
          <MessageCircle size={15} />Simular por data
        </Button>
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
        <label className="agent-form-field"><span>Aviso ao contato (opcional)</span>
          <Textarea rows={3} maxLength={1000} value={draft.message} placeholder="Estamos em recesso até 5 de janeiro. Voltamos no dia 6!"
            onChange={e => setDraft({ ...draft, message: e.target.value })} />
          <small className="agent-help">O aviso acompanha a primeira resposta do agente em cada conversa durante o período.</small>
        </label>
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
