"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useActionToast } from "@/components/ui/toast";
import { UnsavedForm } from "@/components/ui/unsaved-changes";
import { renderBroadcast, type BroadcastTemplate } from "@/modules/whatsapp/template";
import {
  BIRTHDAY_DISCOUNT_TOKEN,
  BIRTHDAY_NAME_TOKEN,
  MAX_BIRTHDAY_DAY_OFFSET,
  MAX_BIRTHDAY_DISCOUNT_LENGTH,
  MAX_BIRTHDAY_MESSAGE_LENGTH,
  birthdayMetaParameters,
  defaultBirthdayMetaParameters,
  renderBirthdayReminder,
  type BirthdayMetaParameter,
  type BirthdayReminderConfig,
} from "@/modules/crm/birthday-config";
import { loadBirthdayTemplatesAction, saveBirthdayReminderAction } from "./birthday-actions";
import { FormSaveBar } from "./SaveBar";

const PREVIEW_NAME = "Maria";
const DAY_OPTIONS = [
  { value: "birthday", label: "No dia do aniversário" },
  { value: "before", label: "Antes do aniversário" },
  { value: "after", label: "Depois do aniversário" },
];
const META_PARAMETER_OPTIONS = [
  { value: "nome", label: "Nome do contato" },
  { value: "desconto", label: "Oferta de aniversário" },
];

export function BirthdayReminderSettings({
  agentId,
  config,
  metaConnected,
}: {
  agentId: string;
  config: BirthdayReminderConfig;
  metaConnected: boolean;
}) {
  const [draft, setDraft] = useState(config);
  const [dayPosition, setDayPosition] = useState(
    config.dayOffset < 0 ? "before" : config.dayOffset > 0 ? "after" : "birthday",
  );
  const [templates, setTemplates] = useState<BroadcastTemplate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, save, pending] = useActionState(saveBirthdayReminderAction, null);
  useActionToast(result, pending, { entity: "lembrete de aniversário" });

  async function loadTemplates() {
    setLoading(true);
    setTemplates(null);
    setError("");
    try {
      const response = await loadBirthdayTemplatesAction(agentId);
      if (response.ok) setTemplates(response.templates);
      else setError(response.error);
    } catch {
      setError("Não foi possível consultar os modelos na Meta. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  const metaTemplate = draft.metaTemplate;
  const parameters = metaTemplate
    ? birthdayMetaParameters(metaTemplate, PREVIEW_NAME, draft.discount, draft.metaParameters)
    : null;
  return (
    <UnsavedForm action={save} result={result} label="Lembrete de aniversário">
      <input type="hidden" name="agentId" value={agentId} />
      <input type="hidden" name="config" value={JSON.stringify(draft)} />
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3>Mensagem de lembrete para aniversariantes</h3>
          <p className="agent-help !m-0">
            Programe uma felicitação com base na data de nascimento cadastrada no CRM.
          </p>
        </div>
        <Switch
          checked={draft.enabled}
          label="Enviar mensagem de aniversário"
          accent="signal"
          disabled={pending}
          onCheckedChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
        />
      </div>

      <section className="agent-form-section">
        <h3>Quando enviar</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="agent-form-field">
            <span id="birthday-day-label">Dia do envio</span>
            <SelectMenu
              label="Dia do envio"
              labelledBy="birthday-day-label"
              options={DAY_OPTIONS}
              value={dayPosition}
              disabled={pending}
              onChange={(position) => {
                setDayPosition(position);
                setDraft((current) => {
                  const days = Math.abs(current.dayOffset) || 1;
                  return { ...current, dayOffset: position === "birthday" ? 0 : (position === "before" ? -days : days) };
                });
              }}
            />
          </div>
          {dayPosition !== "birthday" && (
            <label className="agent-form-field">
              <span>Quantidade de dias</span>
              <Input
                type="number"
                value={Math.abs(draft.dayOffset) || ""}
                min={1}
                max={MAX_BIRTHDAY_DAY_OFFSET}
                step={1}
                required
                disabled={pending}
                onChange={(event) => {
                  const days = Math.max(0, Number(event.target.value));
                  setDraft((current) => ({ ...current, dayOffset: dayPosition === "before" ? -days : days }));
                }}
              />
            </label>
          )}
          <label className="agent-form-field">
            <span>Horário do envio</span>
            <Input
              type="time"
              value={draft.sendTime}
              step={60}
              required
              disabled={pending}
              onChange={(event) => {
                const sendTime = event.target.value;
                setDraft((current) => ({ ...current, sendTime }));
              }}
            />
          </label>
        </div>
        <p className="agent-help">O envio segue o fuso da agenda do agente principal.</p>
      </section>

      <section className="agent-form-section">
        <h3>Oferta de aniversário</h3>
        <label className="agent-form-field">
          <span>Desconto ou benefício (opcional)</span>
          <Input
            value={draft.discount}
            placeholder="Ex. 15% de desconto na primeira sessão"
            maxLength={MAX_BIRTHDAY_DISCOUNT_LENGTH}
            disabled={pending}
            onChange={(event) => {
              const discount = event.target.value;
              setDraft((current) => ({ ...current, discount }));
            }}
          />
        </label>
      </section>

      <section className="agent-form-section">
        <h3>Mensagem pelo QR Code</h3>
        <p className="agent-help">
          Para contatos com conversa pelo QR Code, o envio usa o mesmo número da conversa.
        </p>
        <label className="agent-form-field">
          <span>Texto da mensagem</span>
          <Textarea
            value={draft.text}
            onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value }))}
            disabled={pending}
            required
            rows={3}
            maxLength={MAX_BIRTHDAY_MESSAGE_LENGTH}
            aria-describedby="birthday-message-variables"
          />
        </label>
        <p id="birthday-message-variables" className="agent-help">
          Use <code>{BIRTHDAY_NAME_TOKEN}</code> para incluir o nome do contato e <code>{BIRTHDAY_DISCOUNT_TOKEN}</code> para posicionar a oferta no texto. Sem essa variável, a oferta aparece ao final.
        </p>
        {draft.text.trim() && (
          <div className="agent-example whitespace-pre-wrap">
            <small>Prévia da mensagem</small>
            <p>{renderBirthdayReminder(draft.text, PREVIEW_NAME, draft.discount)}</p>
          </div>
        )}
      </section>

      <section className="agent-form-section">
        <h3>Modelo de mensagem da Meta</h3>
        <p className="agent-help">
          Conversas da Meta e contatos sem conversa usam um modelo aprovado. Para os contatos sem
          conversa, o envio sai pela Meta da unidade principal.
        </p>
        <p className="agent-help">
          Para enviar uma oferta pela Meta, associe uma variável à oferta de aniversário ou escolha um modelo aprovado que traga o mesmo texto da oferta.
        </p>
        {!metaConnected && (
          <p className="agent-help">
            Conecte a API oficial da Meta na unidade principal em <Link href="/integracoes/whatsapp-oficial" className="agent-inline-link">Integrações</Link> para escolher um modelo.
          </p>
        )}
        {templates && metaConnected && (
          <div className="agent-form-field">
            <span id="birthday-meta-template-label">Modelo aprovado</span>
            <SelectMenu
              label="Modelo aprovado"
              labelledBy="birthday-meta-template-label"
              value={metaTemplate?.id ?? ""}
              options={[
                { value: "", label: "Escolha um modelo" },
                ...templates.map((template) => ({ value: template.id, label: `${template.name} · ${template.language}` })),
              ]}
              disabled={pending || loading}
              onChange={(id) => {
                const template = templates.find((item) => item.id === id);
                if (!template) return;
                setDraft((current) => ({
                  ...current,
                  metaTemplate: template,
                  metaParameters: defaultBirthdayMetaParameters(template),
                }));
                setTemplates(null);
              }}
            />
          </div>
        )}
        {draft.metaParameters.map((parameter, index) => {
          const label = `Variável {{${index + 1}}}`;
          const labelId = `birthday-meta-parameter-${index}`;
          return (
            <div key={labelId} className="agent-form-field">
              <span id={labelId}>{label}</span>
              <SelectMenu
                label={label}
                labelledBy={labelId}
                value={parameter}
                options={META_PARAMETER_OPTIONS}
                disabled={pending}
                onChange={(value) => setDraft((current) => ({
                  ...current,
                  metaParameters: current.metaParameters.map((entry, slot) => slot === index ? value as BirthdayMetaParameter : entry),
                }))}
              />
            </div>
          );
        })}
        {metaTemplate && (
          <div className="agent-example whitespace-pre-wrap">
            <small>{metaTemplate.name} · {metaTemplate.language}</small>
            <p>{parameters ? renderBroadcast(metaTemplate, parameters) : metaTemplate.body}</p>
            {!parameters && <p className="agent-help">Confira a oferta e as variáveis para visualizar a mensagem preenchida.</p>}
          </div>
        )}
        {error && <p className="agent-help" role="status">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {metaConnected && (
            <Button type="button" variant="outline" size="sm" loading={loading} disabled={pending} onClick={loadTemplates}>
              <Download size={14} aria-hidden />
              {metaTemplate ? "Trocar modelo" : "Carregar modelos da Meta"}
            </Button>
          )}
          {metaTemplate && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending || loading}
              onClick={() => setDraft((current) => ({
                ...current, metaTemplate: null, metaParameters: [], metaConsentConfirmed: false,
              }))}
            >
              Remover modelo
            </Button>
          )}
        </div>
        {metaTemplate && (
          <label className="mt-4 flex items-start gap-3">
            <input
              type="checkbox"
              checked={draft.metaConsentConfirmed}
              onChange={(event) => setDraft((current) => ({ ...current, metaConsentConfirmed: event.target.checked }))}
              disabled={pending}
              className="mt-1 accent-iris"
            />
            <span>Os contatos que receberão o lembrete pela Meta autorizaram mensagens da minha empresa pelo WhatsApp.</span>
          </label>
        )}
      </section>
      <FormSaveBar result={result} pending={pending} />
    </UnsavedForm>
  );
}
