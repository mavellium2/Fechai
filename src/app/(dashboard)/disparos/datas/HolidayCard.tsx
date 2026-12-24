"use client";

import { useEffect, useId, useState } from "react";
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
import type { HolidayState } from "@/modules/broadcasts/holiday-copy";
import { holidayState, messageCostLabel, sendDurationLabel, totalCostLabel } from "@/modules/broadcasts/holiday-copy";
import {
  cleanSignature, findHoliday, HOLIDAY_BUTTONS, holidayBody, SIGNATURE_LIMIT,
  type HolidayKey,
} from "@/modules/broadcasts/holidays";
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
  const state = holidayState(active, templateStatus);
  return (
    <section aria-label={holiday.label} className="space-y-4 rounded-surface border border-white/10 p-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">{holiday.label}</h2>
          <p className="text-sm text-white/65">{when}, horário de Brasília</p>
        </div>
        <Badge tone={state.tone}>{state.badge}</Badge>
      </header>
      <p className="text-xs text-white/65">
        Disparo pela API oficial da Meta (Marketing), não pelo QR code. Não sai na hora: sai no dia e horário acima. {messageCostLabel()} por mensagem entregue.
      </p>
      {isActive ? (
        <ActiveHoliday holidayKey={holidayKey} label={holiday.label} active={active} state={state} />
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

function ActiveHoliday({ holidayKey, label, active, state }: {
  holidayKey: HolidayKey;
  label: string;
  active: HolidayCampaign[];
  state: HolidayState;
}) {
  const router = useRouter();
  const save = useSaveFeedback({ entity: "data comemorativa" });
  const total = active.reduce((sum, c) => sum + c.contacts, 0);
  const paused = active.find((c) => c.status === "paused");
  const finished = active.every((c) => c.status === "completed");
  return (
    <div className="space-y-4">
      <p className="text-sm text-white/85">
        <span className="font-medium text-white">{state.headline}</span>{" "}
        {finished ? "Enviada para" : "Vai para"} {people(total)}.
      </p>
      {!finished && state.template && (
        <p className="text-sm text-white/85">
          Modelo na Meta: <Badge tone={state.template.tone}>{state.template.label}</Badge>
        </p>
      )}
      {paused ? (
        <Alert tone="warn">{paused.error ?? "O envio está pausado."} Abra o disparo para retomar.</Alert>
      ) : (
        !finished && !state.template?.label.startsWith("Aprovado") && (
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
              description: "Antes do horário, cancela tudo. Durante o envio, cancela só quem ainda não recebeu. Você pode ativar de novo depois.",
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
  const [loading, setLoading] = useState(true);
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

  // Carrega a lista ao abrir o cartão, para o custo aparecer antes de ativar.
  useEffect(() => {
    let current = true;
    loadHolidayContacts()
      .then((result) => {
        if (!current) return;
        if (result.ok) setReview({ contacts: result.contacts, recent: result.recent });
        else setError(result.error);
      })
      .catch(() => current && setError("Não foi possível carregar os contatos. Tente de novo."))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, []);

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

  const markAll = () => setRemoved(new Set());
  const unmarkAll = () => setRemoved(new Set(review?.contacts.map((c) => c.phone)));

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
            A frase de {label} também aparece no fim da resposta do agente, de 28/12 até o horário do disparo. Dentro da
            conversa, não tem custo extra. O disparo pula quem já recebeu a frase.
          </p>
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {!review ? (
        <Button variant="outline" loading={loading} onClick={() => void load()}>
          {error ? "Tentar de novo" : "Carregar contatos"}
        </Button>
      ) : review.contacts.length === 0 ? (
        <Alert tone="info">Nenhum contato já escreveu para a empresa e pode receber.</Alert>
      ) : (
        <>
          <p className="text-sm text-white/85">
            Recebe quem já escreveu para a empresa. Ficam de fora contatos bloqueados, quem pediu para parar e quem foi
            desqualificado.
          </p>
          <SendCost contacts={chosen.length} />
          <fieldset disabled={save.saving}>
            <legend className="text-sm font-medium text-white">
              {chosen.length} de {people(review.contacts.length)} marcados
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={markAll}>Marcar todos</Button>
              <Button type="button" variant="outline" onClick={unmarkAll}>Desmarcar todos</Button>
            </div>
            <p className="mt-2 text-xs text-white/65">Para testar, deixe só 2 ou 3 contatos marcados.</p>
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
            Estes contatos autorizaram receber mensagens da minha empresa pelo WhatsApp. A Meta cobra cada mensagem entregue como Marketing.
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

/** Custo no pior caso: todos os marcados recebem e a Meta cobra cada um. */
function SendCost({ contacts }: { contacts: number }) {
  return (
    <p className="rounded-control border border-white/10 px-3 py-2 text-sm text-white/85" aria-live="polite">
      <span className="font-medium text-white">Custo estimado: até {totalCostLabel(contacts)}</span> para {people(contacts)}
      {" "}({messageCostLabel()} por mensagem entregue, como Marketing). Quem não receber, por número inativo, não é
      cobrado.
      {contacts > 0 && <> O envio leva {sendDurationLabel(contacts)}, a partir do horário marcado.</>}
    </p>
  );
}
