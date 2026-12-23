"use client";

import { Input } from "@/components/ui/input";
import { windowClock, windowFromClock, windowTimesValid, type FollowUpWindow } from "@/modules/follow-up/config";

const WEEKDAYS = [["D", 0, "domingo"], ["S", 1, "segunda"], ["T", 2, "terça"], ["Q", 3, "quarta"], ["Q", 4, "quinta"], ["S", 5, "sexta"], ["S", 6, "sábado"]] as const;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Dias efetivos da janela: sem lista salva, vale todo dia. */
export const activeFollowUpDays = (weekdays: number[] | undefined) => weekdays ?? ALL_DAYS;

/** Erro da janela de envio (horas invertidas ou nenhum dia), ou `null`. */
export function followUpWindowError(window: FollowUpWindow): string | null {
  if (activeFollowUpDays(window.weekdays).length === 0) return "Escolha ao menos um dia da semana.";
  return windowTimesValid(window) ? null : "O horário de envio precisa terminar depois de começar.";
}

/** Seletor dos dias da semana em que o follow-up pode sair. */
export function FollowUpDays({ weekdays, onChange }: { weekdays: number[] | undefined; onChange: (days: number[]) => void }) {
  const active = activeFollowUpDays(weekdays);
  const toggle = (day: number) => onChange(active.includes(day) ? active.filter((d) => d !== day) : [...active, day].sort());
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Dias da semana de envio">
      {WEEKDAYS.map(([letter, day, name]) => (
        <button type="button" key={day} aria-pressed={active.includes(day)} aria-label={name} title={name} onClick={() => toggle(day)}
          className={`h-8 w-8 rounded-full border text-sm ${active.includes(day) ? "border-white/40 bg-white/15 text-ink panel:text-white" : "border-white/10 text-neutral panel:text-white/45"}`}>{letter}</button>
      ))}
    </div>
  );
}

/** Início e fim do envio, em qualquer horário (HH:MM). Fim "00:00" = meia-noite. */
export function FollowUpTimes({ window, onChange }: { window: FollowUpWindow; onChange: (times: NonNullable<ReturnType<typeof windowFromClock>>) => void }) {
  const clock = windowClock(window);
  const change = (start: string, end: string) => {
    const times = windowFromClock(start, end);
    if (times) onChange(times);
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-neutral panel:text-white/60">
      <span>Das</span>
      <Input type="time" aria-label="Início do horário de envio" value={clock.start} onChange={(e) => change(e.target.value, clock.end)} className="w-28" />
      <span>às</span>
      <Input type="time" aria-label="Fim do horário de envio (exclusivo; 00:00 é meia-noite)" value={clock.end} onChange={(e) => change(clock.start, e.target.value)} className="w-28" />
    </div>
  );
}
