import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SelectMenu } from "@/components/ui/select-menu";
import { dailyStartOf, type SendSchedule } from "./broadcast-draft";
import { SendEstimate } from "./SendEstimate";

const TIMEZONES = [
  { value: "America/Sao_Paulo", label: "Horário de Brasília" },
  { value: "America/Manaus", label: "Manaus" },
  { value: "America/Rio_Branco", label: "Rio Branco" },
  { value: "America/Noronha", label: "Fernando de Noronha" },
  { value: "UTC", label: "UTC" },
];

/** Nome do disparo, início, faixa de horário e estimativa. */
export function ScheduleSection({ name, onName, schedule, onSchedule, total, busy }: {
  name: string;
  onName: (name: string) => void;
  schedule: SendSchedule;
  onSchedule: (change: Partial<SendSchedule>) => void;
  /** Quantas mensagens saem. */
  total: number;
  busy: boolean;
}) {
  const { start, date, time, timezone, windowStart, windowEnd } = schedule;
  return (
    <section aria-labelledby="when-title" className="space-y-4 rounded-control border border-white/10 p-4">
      <h3 id="when-title" className="text-sm font-medium text-white">
        Quando enviar
      </h3>
      <label className="block text-xs text-white/70">
        Nome do disparo <span className="text-white/45">(só você vê)</span>
        <Input className="mt-1" value={name} maxLength={100} onChange={(e) => onName(e.target.value)} disabled={busy} />
      </label>
      <SegmentedControl
        label="Início do disparo"
        value={start}
        disabled={busy}
        options={[
          { value: "now", label: "Assim que possível" },
          { value: "scheduled", label: "Agendar" },
        ]}
        onSelect={(next) => onSchedule({ start: next })}
      />
      {start === "scheduled" ? (
        <div className="grid grid-cols-3 gap-2">
          <label className="text-xs text-white/70">
            Data
            <Input type="date" className="mt-1" value={date} onChange={(e) => onSchedule({ date: e.target.value })} disabled={busy} />
          </label>
          <label className="text-xs text-white/70">
            Começa às
            <Input type="time" className="mt-1" value={time} onChange={(e) => onSchedule({ time: e.target.value })} disabled={busy} />
          </label>
          <label className="text-xs text-white/70">
            Último envio às
            <Input type="time" className="mt-1" value={windowEnd} onChange={(e) => onSchedule({ windowEnd: e.target.value })} disabled={busy} />
          </label>
          <p className="col-span-3 text-xs text-white/50">
            Se não terminar até o último horário, para e continua no dia seguinte
            {time ? ` às ${time}` : " no mesmo horário de início"}.
          </p>
        </div>
      ) : (
        <fieldset>
          <legend className="text-xs text-white/70">Enviar todos os dias entre</legend>
          <div className="mt-1 flex items-center gap-2">
            <Input type="time" aria-label="Começar a enviar às" value={windowStart} onChange={(e) => onSchedule({ windowStart: e.target.value })} disabled={busy} />
            <span className="text-sm text-white/55">e</span>
            <Input type="time" aria-label="Parar de enviar às" value={windowEnd} onChange={(e) => onSchedule({ windowEnd: e.target.value })} disabled={busy} />
          </div>
        </fieldset>
      )}
      <SendEstimate
        total={total}
        timezone={timezone}
        scheduled={start === "scheduled" ? { date, time } : null}
        windowStart={dailyStartOf(schedule)}
        windowEnd={windowEnd}
      />
      <details>
        <summary className="cursor-pointer text-xs text-white/60">Fuso horário</summary>
        <SelectMenu
          label="Fuso horário"
          value={timezone}
          onChange={(next) => onSchedule({ timezone: next })}
          disabled={busy}
          className="mt-2 w-full"
          options={TIMEZONES}
        />
      </details>
    </section>
  );
}

/** Avisos que a pessoa confirma antes do envio: contatos recentes e autorização. */
export function SendConfirmations({ recent, acknowledge, onAcknowledge, consent, onConsent, busy }: {
  recent: string[];
  acknowledge: boolean;
  onAcknowledge: (value: boolean) => void;
  consent: boolean;
  onConsent: (value: boolean) => void;
  busy: boolean;
}) {
  return (
    <>
      {recent.length > 0 && (
        <Alert tone="warn">
          <p className="text-sm">
            {recent.length === 1 ? "1 contato recebeu" : `${recent.length} contatos receberam`} disparo nos
            últimos 7 dias. Mensagens seguidas aumentam o risco de denúncia do seu número.
          </p>
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1 accent-iris"
              checked={acknowledge}
              onChange={(e) => onAcknowledge(e.target.checked)}
              disabled={busy}
            />
            Enviar mesmo assim
          </label>
        </Alert>
      )}

      <label className="flex items-start gap-3 rounded-control border border-white/10 p-4 text-sm text-white/85">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => onConsent(e.target.checked)}
          disabled={busy}
          className="mt-1 accent-iris"
        />
        <span>
          Estes contatos autorizaram receber mensagens da minha empresa pelo WhatsApp.
          <span className="mt-1 block text-xs text-white/55">
            Fica registrado com seu usuário e horário.
          </span>
        </span>
      </label>
    </>
  );
}
