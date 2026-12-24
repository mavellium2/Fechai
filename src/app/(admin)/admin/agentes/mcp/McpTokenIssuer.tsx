"use client";

import { useId, useState } from "react";
import { KeyRound } from "lucide-react";
import { actionFocus } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { FilterPills } from "@/components/ui/filter-pills";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useSaveFeedback } from "@/components/ui/toast/use-save-feedback";
import { cn } from "@/lib/utils";
import { issueMcpTokenAction } from "./actions";
import { ConnectGuide } from "./ConnectGuide";
import { MAX_TTL_DAYS, MIN_TTL_DAYS, missingForToken } from "./mcp-list";
import type { IssuedToken } from "./TokenCreated";

/** As três permissões funcionam (`propose` só cria proposta; quem aplica é o superadmin). Espelha `EMITTABLE_MCP_SCOPES`. */
const SCOPE_OPTIONS = [
  { value: "read", label: "Ler a configuração", hint: "Persona, instruções, habilidades e nomes dos documentos. Não vê conversas, contatos nem senhas.", available: true },
  { value: "simulate", label: "Simular conversas", hint: "Conversa com o agente em modo de teste. Nada chega a um contato, mas consome uso de IA.", available: true },
  { value: "propose", label: "Propor mudanças", hint: "Envia sugestões para a aba Propostas. Nada muda no agente sem a sua aprovação.", available: true },
] as const;

const OTHER = "outra";
const TTL_OPTIONS = [{ value: "7", label: "7 dias" }, { value: "30", label: "30 dias" }, { value: "90", label: "90 dias" }, { value: "365", label: "1 ano" }, { value: OTHER, label: "Outra" }];
const DAY_MS = 86_400_000;

const section = "p-4 sm:p-6";
const heading = "font-display text-base font-semibold text-ink panel:text-white";
const muted = "text-neutral panel:text-white/65";

function Scopes({ value, onToggle }: { value: readonly string[]; onToggle: (scope: string) => void }) {
  return (
    <fieldset className={cn(section, "min-w-0")}>
      <legend className={cn(heading, "float-left w-full")}>O que a ferramenta pode fazer?</legend>
      <div className="clear-both space-y-2 pt-4">
        {SCOPE_OPTIONS.map((scope) => (
          <label key={scope.value} className={cn("flex cursor-pointer items-start gap-3 rounded-control border p-4 transition-colors", value.includes(scope.value) ? "border-signal/60 bg-signal/10" : "border-ink/10 hover:bg-ink/5 panel:border-white/10 panel:hover:bg-white/5")}>
            <input
              type="checkbox" checked={value.includes(scope.value)} disabled={!scope.available} onChange={() => onToggle(scope.value)}
              className={cn("mt-0.5 size-4 shrink-0 accent-signal focus-visible:outline-none focus-visible:ring-2", actionFocus)}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink panel:text-white">{scope.label}</span>
              <span className={cn("mt-1 block text-sm", muted)}>{scope.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {value.length > 0 && !value.includes("read") && <p role="status" className="mt-3 text-sm text-amber-800 panel:text-warn">Sem a leitura, a ferramenta não consegue listar os agentes da empresa.</p>}
    </fieldset>
  );
}

function Validity({ days, custom, now, onChange }: { days: string; custom: boolean; now: string; onChange: (days: string, custom: boolean) => void }) {
  const id = useId();
  const count = Number(days);
  const valid = Number.isInteger(count) && count >= MIN_TTL_DAYS && count <= MAX_TTL_DAYS;
  return (
    <section className={section}>
      <h2 className={heading}>Por quanto tempo vale?</h2>
      <div className="mt-4"><FilterPills label="Validade" options={TTL_OPTIONS} value={custom ? OTHER : days} onChange={(value) => (value === OTHER ? onChange(days, true) : onChange(value, false))} /></div>
      {custom && (
        <Field label="Validade em dias" htmlFor={id} hint={`De ${MIN_TTL_DAYS} a ${MAX_TTL_DAYS}.`} className="mt-4 max-w-40">
          <Input {...fieldProps(id, { hint: true })} type="number" inputMode="numeric" min={MIN_TTL_DAYS} max={MAX_TTL_DAYS} value={days} onChange={(event) => onChange(event.target.value, true)} />
        </Field>
      )}
      {valid && <p className={cn("mt-3 text-sm", muted)}>Para de funcionar em {new Date(Date.parse(now) + count * DAY_MS).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Você pode revogar antes.</p>}
    </section>
  );
}

/** Criação de um token. O token em claro sobe por `onIssued` e não fica guardado aqui. */
export function McpTokenIssuer({ tenants, serverUrl, now, onIssued }: { tenants: { id: string; name: string }[]; serverUrl: string; now: string; onIssued: (issued: IssuedToken) => void }) {
  const uid = useId();
  const [tenantId, setTenantId] = useState("");
  const [label, setLabel] = useState("");
  const [validity, setValidity] = useState({ days: "30", custom: false });
  const [scopes, setScopes] = useState<string[]>(["read"]);
  // Carregando, erro e sucesso vão ao toast (TOASTS.md).
  const save = useSaveFeedback({ entity: "token", action: "create", gender: "m" });
  const ttlDays = Number(validity.days);
  const blocked = missingForToken({ tenantId, label, scopes, ttlDays });

  function issue() {
    // `run` nunca lança: action que rejeita (rede, servidor) vira toast de erro
    // via `errorToResult`, e redirects do Next (sessão expirada) passam intactos.
    void save.run(async () => {
      const next = await issueMcpTokenAction({ tenantId, label, scopes, ttlDays });
      if (!next.ok) return { ok: false, error: next.error };
      onIssued(next);
      return { ok: true, info: "Token criado. Copie-o agora." };
    });
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0 space-y-4">
        <div className="divide-y divide-ink/10 rounded-surface border border-ink/10 bg-white panel:divide-white/10 panel:border-white/10 panel:bg-white/5">
          <section className={section}>
            <h2 id={`${uid}-tenant`} className={heading}>Para qual empresa?</h2>
            <SelectMenu
              accent="signal" className="mt-4 max-w-md" label="Empresa do token" labelledBy={`${uid}-tenant`} searchable={tenants.length > 8}
              placeholder="Escolha uma empresa" value={tenantId} options={tenants.map((tenant) => ({ value: tenant.id, label: tenant.name }))} onChange={setTenantId}
            />
            <p className={cn("mt-3 text-sm", muted)}>O token só enxerga os agentes desta empresa.</p>
          </section>
          <Scopes value={scopes} onToggle={(scope) => setScopes((current) => (current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]))} />
          <Validity {...validity} now={now} onChange={(days, custom) => setValidity({ days, custom })} />
          <section className={section}>
            <Field label="Nome do token" htmlFor={`${uid}-label`} hint="Para reconhecer na lista quem usa.">
              <Input {...fieldProps(`${uid}-label`, { hint: true })} className="max-w-md" value={label} maxLength={80} placeholder="Ex.: Claude Code do notebook" onChange={(event) => setLabel(event.target.value)} />
            </Field>
          </section>
        </div>
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-surface border border-ink/10 bg-white px-4 py-3 panel:border-white/10 panel:bg-ink">
          <p role="status" className={cn("w-full text-sm empty:hidden sm:w-auto sm:min-w-0 sm:flex-1", muted)}>{blocked}</p>
          <Button type="button" variant="cta" className="ml-auto text-ink" onClick={issue} loading={save.saving} loadingLabel="Criando o token" disabled={Boolean(blocked)}><KeyRound size={16} aria-hidden />Criar token</Button>
        </div>
      </div>
      <ConnectGuide serverUrl={serverUrl} title="Como conectar depois" />
    </div>
  );
}
