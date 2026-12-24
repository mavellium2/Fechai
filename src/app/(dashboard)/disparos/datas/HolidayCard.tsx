"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSaveFeedback } from "@/components/ui/toast/use-save-feedback";
import type { HolidayCampaign, HolidayContact } from "@/modules/broadcasts/holiday-greetings";
import { formatBRL } from "@/lib/format";
import { durationLabel, estimateBroadcast } from "@/modules/broadcasts/estimate";
import {
  cleanSignature, findHoliday, HOLIDAY_BUTTONS, holidayBody, holidayCostCents, holidayWindowEnd, SIGNATURE_LIMIT,
  type HolidayKey,
} from "@/modules/broadcasts/holidays";
import { templateStatusLabel } from "@/modules/whatsapp/template-draft";
import { formatPhone } from "../labels";
import { WhatsAppBubble } from "../modelos/WhatsAppBubble";
import { activateHoliday, deactivateHoliday, loadHolidayContacts } from "./actions";

export type SendOptions = { monthKey: string; month: number; days: number[]; defaultDay: number; defaultTime: string };
type Review = { contacts: HolidayContact[]; recent: number };
const people = (n: number) => `${n} ${n === 1 ? "contato" : "contatos"}`;

export function HolidayCard({ holidayKey, when, active, templateStatus, defaultSignature, sendOptions }: {
  holidayKey: HolidayKey;
  when: string;
  active: HolidayCampaign[];
  /** Situação do modelo na Meta; `null` = sem envio ativo ou não deu para consultar. */
  templateStatus: string | null;
  defaultSignature: string;
  /** Dia e horário escolhidos pela clínica; `null` = horário fixo da data. */
  sendOptions: SendOptions | null;
}) {
  const holiday = findHoliday(holidayKey)!;
  const [signature, setSignature] = useState(defaultSignature);
  const [sendDay, setSendDay] = useState(sendOptions?.defaultDay ?? 0);
  const [sendTime, setSendTime] = useState(sendOptions?.defaultTime ?? "");
  const isActive = active.length > 0;
  return (
    <section aria-label={holiday.label} className="space-y-4 rounded-surface border border-white/10 p-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">{holiday.label}</h2>
          <p className="text-sm text-white/65">{when}, horário de Brasília</p>
        </div>
        <Badge tone={isActive ? "success" : "neutral"}>{isActive ? "Ativa" : "Desativada"}</Badge>
      </header>
      {isActive ? (
        <ActiveHoliday holidayKey={holidayKey} label={holiday.label} active={active} templateStatus={templateStatus} />
      ) : (
        <>
          <WhatsAppBubble
            header=""
            body={holidayBody(holiday, cleanSignature(signature) || "sua empresa")}
            footer=""
            buttons={HOLIDAY_BUTTONS}
          />
          <ActivateHoliday
            holidayKey={holidayKey}
            label={holiday.label}
            signature={signature}
            onSignature={setSignature}
            sendOptions={sendOptions}
            sendDay={sendDay}
            sendTime={sendTime}
            onSendDay={setSendDay}
            onSendTime={setSendTime}
          />
        </>
      )}
    </section>
  );
}

function ActiveHoliday({ holidayKey, label, active, templateStatus }: {
  holidayKey: HolidayKey;
  label: string;
  active: HolidayCampaign[];
  templateStatus: string | null;
}) {
  const router = useRouter();
  const save = useSaveFeedback({ entity: "data comemorativa" });
  const total = active.reduce((sum, c) => sum + c.contacts, 0);
  const status = templateStatus ? templateStatusLabel(templateStatus) : null;
  const paused = active.find((c) => c.status === "paused");
  const finished = active.every((c) => c.status === "completed");
  return (
    <div className="space-y-4">
      <p className="text-sm text-white/85">
        {finished ? "Envio concluído para" : "Vai para"} {people(total)}.
        {status && !finished && <> Modelo na Meta: <Badge tone={status.tone}>{status.label}</Badge></>}
      </p>
      {paused ? (
        <Alert tone="warn">{paused.error ?? "O envio está pausado."} Abra o disparo para retomar.</Alert>
      ) : (
        !finished && templateStatus !== "APPROVED" && (
          <Alert tone="warn">
            A mensagem só sai se a Meta aprovar o modelo antes do horário. Se não aprovar, o envio pausa e ninguém recebe.
          </Alert>
        )
      )}
      <ul className="space-y-1 text-sm">
        {active.map((c, i) => (
          <li key={c.id}>
            <Link className="text-white underline underline-offset-4" href={`/disparos/${c.id}`}>
              Ver disparo{active.length > 1 ? ` ${i + 1}` : ""}
            </Link>
          </li>
        ))}
      </ul>
      {!finished && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => router.refresh()}>Atualizar status</Button>
          <ConfirmButton
            confirm={{
              title: `Desativar a mensagem de ${label}?`,
              description: "Quem ainda não recebeu não vai receber. Você pode ativar de novo depois.",
              confirmLabel: "Desativar",
              tone: "danger",
            }}
            onConfirm={async () => {
              await save.run(() => deactivateHoliday(holidayKey));
              router.refresh();
            }}
          >
            Desativar
          </ConfirmButton>
        </div>
      )}
    </div>
  );
}

function ActivateHoliday({ holidayKey, label, signature, onSignature, sendOptions, sendDay, sendTime, onSendDay, onSendTime }: {
  holidayKey: HolidayKey;
  label: string;
  signature: string;
  onSignature: (value: string) => void;
  sendOptions: SendOptions | null;
  sendDay: number;
  sendTime: string;
  onSendDay: (value: number) => void;
  onSendTime: (value: string) => void;
}) {
  const id = useId();
  const dayId = `${id}-dia`;
  const timeId = `${id}-hora`;
  const router = useRouter();
  const save = useSaveFeedback({ entity: "data comemorativa" });
  const [review, setReview] = useState<Review | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const result = await loadHolidayContacts();
      if (result.ok) setReview({ contacts: result.contacts, recent: result.recent });
      else setError(result.error);
    } catch {
      setError("Não foi possível carregar os contatos. Tente de novo.");
    } finally {
      setLoading(false);
    }
  }

  const chosen = review?.contacts.filter((c) => !removed.has(c.phone)) ?? [];

  async function activate() {
    const result = await save.run(() =>
      activateHoliday({
        key: holidayKey,
        signature,
        phones: chosen.map((c) => c.phone),
        consent,
        ...(sendOptions ? { sendDay, sendTime } : {}),
      }),
    );
    if (result.ok) router.refresh();
  }

  function toggle(phone: string) {
    setRemoved((current) => {
      const next = new Set(current);
      if (!next.delete(phone)) next.add(phone);
      return next;
    });
  }

  return (
    <div className="space-y-4">
      <Field label="Assinatura" htmlFor={id} hint="Aparece no fim da mensagem.">
        <Input
          {...fieldProps(id, { hint: true })}
          value={signature}
          maxLength={SIGNATURE_LIMIT}
          disabled={save.saving}
          onChange={(e) => onSignature(e.target.value)}
        />
      </Field>
      {sendOptions && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Dia do envio" htmlFor={dayId}>
              <select
                {...fieldProps(dayId)}
                className="h-10 w-full rounded-control border border-white/10 bg-transparent px-3 text-sm text-white"
                value={sendDay}
                disabled={save.saving}
                onChange={(e) => onSendDay(Number(e.target.value))}
              >
                {sendOptions.days.map((d) => (
                  <option key={d} value={d} className="text-black">{String(d).padStart(2, "0")}/{sendOptions.month}</option>
                ))}
              </select>
            </Field>
            <Field label="Horário (Brasília)" htmlFor={timeId}>
              <Input
                {...fieldProps(timeId)}
                type="time"
                value={sendTime}
                disabled={save.saving}
                onChange={(e) => onSendTime(e.target.value)}
              />
            </Field>
          </div>
          <p className="text-xs text-white/65">
            Quem falar com a clínica de 28/12 até esse horário também vê a frase de {label} no fim da resposta do agente.
            O disparo pula quem já recebeu a frase.
          </p>
          {review && chosen.length > 0 && (
            <SendCost sendOptions={sendOptions} day={sendDay} time={sendTime} contacts={chosen.length} />
          )}
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {!review ? (
        <Button variant="outline" loading={loading} onClick={() => void load()}>Revisar contatos</Button>
      ) : review.contacts.length === 0 ? (
        <Alert tone="info">Nenhum contato já escreveu para a empresa e pode receber.</Alert>
      ) : (
        <>
          <fieldset disabled={save.saving}>
            <legend className="text-sm font-medium text-white">
              {people(chosen.length)} {chosen.length === 1 ? "vai" : "vão"} receber
            </legend>
            <ul className="mt-2 max-h-64 divide-y divide-white/5 overflow-auto rounded-control border border-white/10">
              {review.contacts.map((c) => (
                <li key={c.phone}>
                  <label className="flex items-center gap-3 px-3 py-2 text-sm text-white/85">
                    <input
                      type="checkbox"
                      className="accent-iris"
                      checked={!removed.has(c.phone)}
                      onChange={() => toggle(c.phone)}
                    />
                    <span className="min-w-0 flex-1 truncate">{c.name ?? "Sem nome"}</span>
                    <span className="font-mono text-xs text-white/60">{formatPhone(c.phone)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {review.recent > 0 && (
            <Alert tone="warn">
              {people(review.recent)} desta lista já {review.recent === 1 ? "recebeu" : "receberam"} disparo nos últimos 7 dias.
            </Alert>
          )}
          <label className="flex items-start gap-3 text-sm text-white/85">
            <input
              type="checkbox"
              className="mt-1 accent-iris"
              checked={consent}
              disabled={save.saving}
              onChange={(e) => setConsent(e.target.checked)}
            />
            Estes contatos autorizaram receber mensagens da minha empresa pelo WhatsApp. A Meta cobra cada envio como Marketing.
          </label>
          <Button
            variant="cta"
            loading={save.saving}
            disabled={!consent || !chosen.length || !cleanSignature(signature) || (sendOptions !== null && !sendTime)}
            onClick={() => void activate()}
          >
            Ativar {label} para {people(chosen.length)}
          </Button>
        </>
      )}
    </div>
  );
}

/** Custo e duração no pior caso: todos os contatos revisados recebem pelo disparo. */
function SendCost({ sendOptions, day, time, contacts }: { sendOptions: SendOptions; day: number; time: string; contacts: number }) {
  const [h, m] = time.split(":").map(Number);
  const end = holidayWindowEnd(h * 60 + m);
  const clock = (v: number) => `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
  const estimate = Number.isFinite(h) && Number.isFinite(m)
    ? estimateBroadcast({
        total: contacts,
        today: "",
        nowTime: "00:00",
        scheduled: { date: `${sendOptions.monthKey}-${String(day).padStart(2, "0")}`, time },
        windowStart: time,
        windowEnd: clock(end),
      })
    : null;
  return (
    <p className="text-sm text-white/85" aria-live="polite">
      Custo estimado: até {formatBRL(holidayCostCents(contacts))} para {people(contacts)}, se todos receberem pelo disparo.
      Quem já tiver recebido a frase não entra na conta.
      {estimate && <> Envio {durationLabel(estimate.sendingMinutes)}.</>}
    </p>
  );
}
