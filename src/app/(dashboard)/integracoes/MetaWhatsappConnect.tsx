"use client";

import type { ReactNode } from "react";
import { useState, useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { Alert, FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { reconnectMetaWhatsapp, saveMetaWhatsapp } from "./actions";
import { AgentRepliesControl, DisconnectControl } from "./WhatsappControls";
import { MetaEmbeddedSignup } from "./MetaEmbeddedSignup";
import { manualSetupOpenByDefault, showTechnicalData, type MetaConnectState } from "@/modules/whatsapp/meta-connect-view";
import type { EmbeddedSignupPublicConfig } from "@/modules/whatsapp/embedded-signup-config";

type Props = {
  embeddedSignup: EmbeddedSignupPublicConfig | null;
  usesEmbeddedSignup: boolean;
  connected: boolean;
  /** O agente responde por este número; desligado, a Meta fica só para Disparos. */
  agentReplies: boolean;
  encryptionConfigured: boolean;
  hasCredentials: boolean;
  displayPhone: string | null;
  phoneNumberId: string | null;
  businessAccountId: string | null;
  webhookUrl: string;
  verifyToken: string | null;
  /** SEG-07: a unidade do número; sem ela, a principal. */
  unitId?: string;
  /** Desde quando está conectado (ISO), se a tela tiver o dado. */
  connectedSince?: string | null;
};

/**
 * A conexão da API oficial da Meta, sozinha no cartão dela: convive com a do QR
 * code, e o que é da conta (agente, grupos, bloqueios) mora no cartão de
 * Atendimento, não aqui.
 */
export function MetaWhatsappConnect(props: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  function reconnect() {
    setError(null);
    setInfo(null);
    start(async () => {
      const result = await reconnectMetaWhatsapp(props.unitId);
      if (!result.ok) setError(result.error ?? "Não foi possível reconectar.");
      else setInfo("Credenciais validadas. O WhatsApp oficial está ativo.");
      router.refresh();
    });
  }

  function submit(formData: FormData) {
    setError(null);
    setInfo(null);
    setWarning(null);
    start(async () => {
      if (props.unitId) formData.set("unitId", props.unitId);
      const result = await saveMetaWhatsapp(formData);
      if (!result.ok) setError(result.error ?? "Não foi possível validar as credenciais.");
      else {
        setInfo("Conta validada e conectada à API oficial da Meta.");
        setWarning(result.warning ?? null);
      }
      router.refresh();
    });
  }

  const state: MetaConnectState = {
    assistedAvailable: Boolean(props.embeddedSignup),
    connected: props.connected,
    hasCredentials: props.hasCredentials,
    usesEmbeddedSignup: props.usesEmbeddedSignup,
  };
  const technical = showTechnicalData(state);
  const manualForm = (
    <MetaCredentialsForm disabled={pending || !props.encryptionConfigured} action={submit} defaults={props} />
  );
  const feedback = (
    <>
      {warning && <Alert tone="warn">{warning}</Alert>}
      <FormFeedback error={error} info={info} />
    </>
  );

  return (
    <div className="space-y-5">
      {!props.encryptionConfigured && (
        <Alert tone="warn" title="Criptografia não configurada">
          O servidor precisa de ENCRYPTION_KEY para guardar o token e o App Secret com segurança.
        </Alert>
      )}

      {props.connected ? (
        <>
          <div className="space-y-1">
            <p className="font-display text-xl font-semibold text-white">
              {props.displayPhone || "Número oficial conectado"}
            </p>
            <p className="text-sm text-white/60">
              {props.connectedSince && formatSince(props.connectedSince) !== "—" && `Conectado desde ${formatSince(props.connectedSince)} · `}
              {props.agentReplies ? "O agente responde por este número." : "Só para Disparos: o agente não responde."}
            </p>
          </div>
          {feedback}
          <Collapsible title="Gerenciar" hint="Reconectar, dados técnicos e desconectar">
            <div className="space-y-5">
              <MetaEmbeddedSignup config={props.embeddedSignup} hasCredentials={props.hasCredentials} disabled={pending} unitId={props.unitId} />
              {props.usesEmbeddedSignup ? (
                <p className="text-sm text-white/60">
                  As novas mensagens chegam sozinhas: a conexão com a Meta já configurou o recebimento.
                </p>
              ) : (
                <Collapsible title="Trocar credenciais" quiet>{manualForm}</Collapsible>
              )}
              {technical && <TechnicalData {...props} />}
              <AgentRepliesControl
                provider="meta"
                unitId={props.unitId}
                agentReplies={props.agentReplies}
                className="border-t border-white/10 pt-5"
              />
              <DisconnectControl provider="meta" unitId={props.unitId} className="border-t border-white/10 pt-5" />
            </div>
          </Collapsible>
        </>
      ) : (
        <>
          <MetaEmbeddedSignup config={props.embeddedSignup} hasCredentials={props.hasCredentials} disabled={pending} unitId={props.unitId} />
          {props.hasCredentials && (
            <div className="space-y-2">
              <p className="text-sm text-white/60">
                As credenciais estão salvas. Revalide para voltar a receber mensagens.
              </p>
              <Button onClick={reconnect} loading={pending} loadingLabel="Validando">
                Reconectar com a Meta
              </Button>
            </div>
          )}
          {feedback}
          <Collapsible title="Prefiro configurar manualmente" defaultOpen={manualSetupOpenByDefault(state)}>
            <div className="space-y-4">
              <div>
                <p className="font-display text-lg font-semibold text-white">Credenciais da Meta</p>
                <p className="mt-1 max-w-prose text-sm text-white/60">
                  Use um token permanente de usuário do sistema. O token e o App Secret são
                  cifrados antes de serem guardados.
                </p>
              </div>
              {manualForm}
            </div>
          </Collapsible>
          {technical && (
            <Collapsible title="Dados técnicos" quiet>
              <TechnicalData {...props} bare />
            </Collapsible>
          )}
        </>
      )}

      <p className="max-w-prose text-sm text-white/55">
        {props.agentReplies
          ? "Use um número diferente do conectado por QR code enquanto o agente responder também pela Meta."
          : "Com a Meta só para Disparos, as conversas são recebidas apenas pelo QR code. Mantenha o QR conectado para acompanhar e responder às mensagens."}
      </p>
      <p className="max-w-prose text-xs text-white/55">
        <strong className="font-medium text-white/70">Regra da API oficial:</strong> texto livre só vai dentro da
        janela de atendimento aberta pelo cliente. Fora dela, a Meta exige um modelo aprovado; follow-ups e
        lembretes sem modelo podem ser recusados.
      </p>
    </div>
  );
}

function formatSince(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/** Recolhível nativo: teclado e leitor de tela vêm de graça; o foco fica visível. */
function Collapsible({
  title,
  hint,
  quiet = false,
  defaultOpen = false,
  children,
}: {
  title: string;
  hint?: string;
  quiet?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={defaultOpen || undefined} className={cn("group rounded-control border border-white/10", !quiet && "bg-white/[0.02]")}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-control px-4 py-3 text-sm font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris [&::-webkit-details-marker]:hidden">
        <span>
          {title}
          {hint && <span className="ml-2 font-normal text-white/55">{hint}</span>}
        </span>
        <ChevronDown size={16} aria-hidden className="shrink-0 text-white/60 transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-white/10 p-4">{children}</div>
    </details>
  );
}

function MetaCredentialsForm({
  disabled,
  action,
  defaults,
}: {
  disabled: boolean;
  action: (data: FormData) => void;
  defaults: Pick<Props, "phoneNumberId" | "businessAccountId">;
}) {
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <Field label="Phone Number ID" htmlFor="meta-phone-id" hint="ID numérico mostrado em Configuração da API.">
        <Input id="meta-phone-id" name="phoneNumberId" defaultValue={defaults.phoneNumberId ?? ""} inputMode="numeric" required disabled={disabled} />
      </Field>
      <Field label="WABA ID" htmlFor="meta-waba-id" hint="ID da conta do WhatsApp Business.">
        <Input id="meta-waba-id" name="businessAccountId" defaultValue={defaults.businessAccountId ?? ""} inputMode="numeric" required disabled={disabled} />
      </Field>
      <Field label="Token de acesso permanente" htmlFor="meta-access-token" hint="Crie para um usuário do sistema com acesso ao WhatsApp.">
        <Input id="meta-access-token" name="accessToken" type="password" autoComplete="off" required disabled={disabled} />
      </Field>
      <Field label="App Secret" htmlFor="meta-app-secret" hint="Configurações do app Meta › Básico.">
        <Input id="meta-app-secret" name="appSecret" type="password" autoComplete="off" required disabled={disabled} />
      </Field>
      <div className="md:col-span-2">
        <Button type="submit" disabled={disabled}>Validar e conectar</Button>
      </div>
    </form>
  );
}

function TechnicalData(
  props: Pick<Props, "webhookUrl" | "verifyToken"> & { bare?: boolean },
) {
  const body = (
    <>
      <p className="text-sm text-white/60">
        No app da Meta, configure o webhook abaixo e assine o campo <span className="font-mono text-white/80">messages</span>.
      </p>
      <dl className="mt-4 space-y-3 text-sm">
        <div>
          <dt className="text-white/50">Callback URL</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2">
            <code className="min-w-0 break-all text-white/85">{props.webhookUrl}</code>
            <CopyButton value={props.webhookUrl} label="Copiar URL" />
          </dd>
        </div>
        {props.verifyToken && (
          <div>
            <dt className="text-white/50">Verify token</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <code className="min-w-0 break-all text-white/85">{props.verifyToken}</code>
              <CopyButton value={props.verifyToken} label="Copiar token" />
            </dd>
          </div>
        )}
      </dl>
    </>
  );
  return props.bare ? body : <Collapsible title="Dados técnicos" quiet>{body}</Collapsible>;
}
