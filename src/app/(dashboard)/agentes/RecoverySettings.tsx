"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { UnsavedForm } from "@/components/ui/unsaved-changes";
import { useActionToast } from "@/components/ui/toast";
import { recoveryText, type RecoveryConfig } from "@/modules/crm/no-show-config";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import { loadBirthdayTemplatesAction, saveRecoveryAction } from "./birthday-actions";
import { FormSaveBar } from "./SaveBar";

export function RecoverySettings({ agentId, initial }: { agentId: string; initial: RecoveryConfig }) {
  const [draft, update] = useState(initial);
  const [result, save, pending] = useActionState(saveRecoveryAction, null);
  useActionToast(result, pending, { entity: "recuperação de faltas" });
  const { channel } = draft;
  const [templates, setTemplates] = useState<BroadcastTemplate[]>(channel.metaTemplate ? [channel.metaTemplate] : []);
  const [error, setError] = useState("");
  async function load() {
    setError("");
    const list = await loadBirthdayTemplatesAction(agentId);
    if (!list.ok) return setError(list.error);
    const valid = list.templates.filter(t => t.parameterCount <= 1);
    setTemplates(valid);
    if (!valid.length) setError("Use um modelo sem variáveis ou com apenas o nome.");
  }
  return (
    <UnsavedForm action={save} result={result} label="Recuperação de faltas">
      <input type="hidden" name="agentId" value={agentId} />
      <input type="hidden" name="config" value={JSON.stringify(draft)} />
      <section className="agent-form-section space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h3>Recuperação de faltas</h3>
          <Switch label="Ativar recuperação de faltas" checked={draft.enabled} disabled={pending}
            onCheckedChange={enabled => update({ ...draft, enabled })} />
        </div>
        <p className="agent-help">Uma mensagem por falta registrada após a ativação, pelo WhatsApp da conversa. A IA só marca outro horário após a confirmação do paciente e com a habilidade de agendar ativa.</p>
        <label className="block">Horas após o horário da consulta
          <Input type="number" min={1} max={48} required value={draft.hours || ""}
            onChange={e => update({ ...draft, hours: Number(e.target.value) })} />
        </label>
        {([["ask", "Perguntar o motivo quando desconhecido"], ["offer", "Oferecer outro horário"]] as const).map(([key, label]) =>
          <label key={key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft[key]} onChange={e => update({ ...draft, [key]: e.target.checked })} />{label}
          </label>)}
        <label className="block">Mensagem pelo QR
          <Textarea required maxLength={300} value={draft.text} onChange={e => update({ ...draft, text: e.target.value })} />
        </label>
        <p className="whitespace-pre-line rounded-control bg-raised p-3 text-sm">{recoveryText(draft, false).replaceAll("{{nome}}", "Maria")}</p>
        <p className="agent-help">Na Meta, o primeiro envio usa exatamente o modelo aprovado. Escolha um que corresponda às opções acima. Sem modelo, só o QR envia.</p>
        <Button type="button" variant="outline" size="sm" onClick={load}>Carregar modelos da Meta</Button>
        {error && <p role="alert">{error}</p>}
        <select aria-label="Modelo para faltas" className="w-full rounded-control border border-line-strong bg-surface p-2 text-fg" value={channel.metaTemplate?.id ?? ""}
          onChange={e => {
            const t = templates.find(item => item.id === e.target.value) ?? null;
            update({ ...draft, channel: { ...channel, metaTemplate: t, metaConsentConfirmed: false, metaParameters: t?.parameterCount ? ["nome"] : [] } });
          }}>
          <option value="">Sem modelo da Meta</option>
          {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {channel.metaTemplate && <>
          <p className="text-sm">{channel.metaTemplate.body}</p>
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={channel.metaConsentConfirmed}
              onChange={e => update({ ...draft, channel: { ...channel, metaConsentConfirmed: e.target.checked } })} />
            Confirmo que os contatos autorizaram as mensagens pela Meta.
          </label>
        </>}
      </section>
      <FormSaveBar result={result} pending={pending} />
    </UnsavedForm>
  );
}
