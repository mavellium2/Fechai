"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronLeft, CalendarDays, CheckCircle2, Clock3, Play, ShieldCheck, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RECESS_MODES, recessRange, type Recess } from "@/modules/agent-engine/recesses";
import { parseLocalDateTime, timeInZone } from "@/modules/scheduling/time";
import { Sandbox } from "../conversas/Sandbox";
import styles from "./RecessSimulation.module.css";

function countdown(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map(n => String(n).padStart(2, "0")).join(":");
}

export type SimulationSession = {
  id: string; itemId: string; date: string; start: string; end: string; deadline: number;
};

export function readSimulation(key: string, items: Recess[], today: string): SimulationSession | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) || "null");
    const item = items.find(row => row.id === data?.itemId);
    if (item && !item.canceled && item.end >= today && data.date >= item.start && data.date <= item.end &&
        typeof data.id === "string" && Number.isFinite(data.deadline) && data.deadline > Date.now() &&
        [data.start, data.end].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) && data.start < data.end) return data;
    sessionStorage.removeItem(key);
  } catch { /* O teste continua disponível sem armazenamento local. */ }
  return null;
}

export function RecessSimulation({ item, today, timezone, agentId, agentName, onBack, minimized, onResume, session, onSession }: {
  minimized: boolean; onResume: () => void; session: SimulationSession | null;
  onSession: (value: SimulationSession | null) => void;
  item: Recess; today: string; timezone: string; agentId: string; agentName: string; onBack: () => void;
}) {
  const [date, setDate] = useState(session?.date ?? (today < item.start ? item.start : today));
  const [start, setStart] = useState(session?.start ?? "09:00");
  const [end, setEnd] = useState(session?.end ?? "09:15");
  const deadline = session?.deadline ?? null;
  const [finished, setFinished] = useState(false);
  const [remaining, setRemaining] = useState(() => deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : 0);
  const from = parseLocalDateTime(date, start, timezone);
  const to = parseLocalDateTime(date, end, timezone);
  const duration = from && to ? (+to - +from) / 1000 : 0;
  const error = !from || !to || date < item.start || date > item.end ||
    timeInZone(from, timezone) !== start || timeInZone(to, timezone) !== end
    ? "Escolha uma data do recesso e horários válidos."
    : end <= start || duration <= 0 ? "O término precisa ser depois do início, no mesmo dia." : "";
  const running = deadline !== null && remaining > 0;

  const minutes = duration / 60;
  const length = [minutes >= 60 && Math.floor(minutes / 60) + " h", minutes % 60 > 0 && minutes % 60 + " min"].filter(Boolean).join(" ");

  useEffect(() => {
    if (!deadline) return;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(seconds);
      if (!seconds) {
        setFinished(true);
        onSession(null);
      }
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline, onSession]);

  function begin() {
    if (error) return;
    setRemaining(duration);
    onSession({ id: crypto.randomUUID(), itemId: item.id, date, start, end, deadline: Date.now() + duration * 1000 });
  }

  function finish() {
    setFinished(true);
    onSession(null);
  }

  return <section className={styles.panel} data-recess-chat={running && !minimized || undefined}>
    {running && <aside className={styles.live} aria-label="Simulação de recesso">
      <div className={styles.row}>
        <div className={styles.inline}>
          {!minimized && <button type="button" className="tenant-icon-button shrink-0" onClick={onBack}
            aria-label="Voltar aos recessos salvos" title="Voltar aos recessos salvos">
            <ChevronLeft size={20} aria-hidden />
          </button>}
          <span className={styles.icon}><Timer size={22} /></span>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <strong>Simulação em andamento</strong>
            <p>{item.name || "Recesso"} · {date.split("-").reverse().join("/")} · {start} – {end}</p>
          </div>
        </div>
        <div className={styles.counter}>
          <small>Tempo restante</small>
          <strong role="timer">{countdown(remaining)}</strong>
        </div>
      </div>
      <progress className={styles.progress} max={duration} value={duration - remaining} aria-label="Tempo decorrido" />
      <div className={styles.row}>
        <p>{minimized ? "O WhatsApp segue o calendário real." : "Conversa de teste · Sem envio ao WhatsApp"}</p>
        <div className={styles.inline}>
          <Button type="button" size="sm" variant="outline" onClick={finish}>Encerrar simulação</Button>
          {minimized && <Button type="button" size="sm" onClick={onResume}>Retomar teste</Button>}
        </div>
      </div>
    </aside>}
    <div hidden={minimized} className={styles.content}>
    {!running && <>
    <div className={styles.row}>
      <Button type="button" size="sm" variant="ghost" onClick={onBack}><ArrowLeft size={16} />Recessos salvos</Button>

    </div>
    <div className={styles.card}>
      <header className={styles.header}>
        <span className={styles.icon}><CalendarDays size={23} /></span>
        <div className="min-w-0 flex-1">
          <small>Simulação de recesso</small>
          <h3>{item.name || "Recesso"} </h3>
        </div>
        <span className={styles.pill}>{recessRange(item)}</span>
      </header>
      <div className={styles.body}>
        {finished ? <div className={styles.row}>
          <strong role="status" className={styles.inline}><CheckCircle2 size={19} />Simulação encerrada</strong>
          <Button type="button" variant="outline" onClick={() => setFinished(false)}>Novo teste</Button>
        </div> : <>
          <div className={styles.row}>
            <strong>Quando simular?</strong>
            {!error && <span className={styles.pill}><Timer size={15} />{length}</span>}
          </div>
          <div className={styles.fields}>
            <label>Data simulada<Input type="date" value={date} min={item.start} max={item.end} readOnly={item.start === item.end} onChange={e => setDate(e.target.value)} /></label>
            <label>Início<Input type="time" value={start} onChange={e => setStart(e.target.value)} /></label>
            <label>Término<Input type="time" value={end} onChange={e => setEnd(e.target.value)} /></label>
          </div>
          {error ? <p role="alert" className="text-red-600">{error}</p> :
            <p>O teste começa ao clicar e termina automaticamente após {length}. Fuso {timezone.replaceAll("_", " ")}.</p>}
          <div className={styles.rule}>
            <Clock3 size={18} /><div><small>Regra de agendamento</small><strong>{RECESS_MODES[item.mode]}</strong></div>
          </div>
        </>}
        <footer className={styles.row}>
          <p className={styles.inline}><ShieldCheck size={18} />O WhatsApp segue o calendário real.</p>
          {!finished && <Button type="button" disabled={!!error} onClick={begin}><Play size={16} />Iniciar simulação</Button>}
        </footer>
      </div>
    </div>
    </>}
    {running && from && session && <Sandbox agentId={agentId} agentName={agentName} simulationDate={date} simulationTime={start}
      simulationClock={{ sessionId: session.id, deadline, current: timeInZone(new Date(+from + (duration - remaining) * 1000), timezone) }} />}
    </div>
  </section>;
}
