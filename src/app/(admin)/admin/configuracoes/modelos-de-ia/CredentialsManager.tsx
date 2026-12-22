"use client";

import { useActionState, useCallback, useEffect, useState, useTransition } from "react";
import { useActionToast } from "@/components/ui/toast";
import { CircleCheck, CircleDashed, KeyRound, Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import type { SafeCredential } from "@/modules/ai/credentials";
import { addAiCredential, clearAiCooldown, removeAiCredential } from "@/app/(admin)/ai-actions";
import { providerLabel } from "./provider-labels";

const PROVIDERS = [
  { value: "gemini", label: "Gemini", badge: "Google" },
  { value: "openai", label: "OpenAI", badge: "GPT" },
  { value: "grok", label: "xAI (Grok)", badge: "xAI" },
  { value: "groq", label: "Groq", badge: "inferência" },
  // Qualquer serviço com API no formato da OpenAI: DeepSeek, Together,
  // OpenRouter, Mistral, Fireworks, Ollama, vLLM… Entra sem deploy porque o
  // formato /chat/completions virou padrão de fato.
  //
  // O rótulo cita exemplos porque "Outro provedor" não dizia o que cabia ali:
  // os quatro de cima são atalhos (já têm URL no código), e esta opção é a que
  // aceita qualquer serviço.
  {
    value: "custom",
    label: "Outro provedor (DeepSeek, OpenRouter, Ollama…)",
    badge: "qualquer um",
    separatorBefore: true,
  },
];

/** "em 3 min" / "em 2 h" — quanto falta da quarentena. */
function untilLabel(iso: string): string | null {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.ceil(min / 60);
  return h < 24 ? `${h} h` : `${Math.ceil(h / 24)} d`;
}

/**
 * Chaves de API cadastradas pelo admin, sem deploy.
 *
 * Mais de uma chave por provedor é o ponto: cada uma pode entrar num degrau
 * diferente da cadeia, então esgotada a primeira a próxima assume. A chave do
 * `.env` continua valendo como padrão de cada provedor.
 *
 * O segredo só trafega uma vez, no cadastro. Depois disso o servidor devolve
 * apenas o rótulo e os últimos quatro dígitos — o bastante para o admin saber
 * qual é qual, e nada além.
 */
export function CredentialsManager({ credentials, serverKeys }: {
  credentials: SafeCredential[];
  /** Quais provedores têm chave no servidor. Só "existe ou não": o valor nunca vem para cá. */
  serverKeys: Record<string, boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [rowError, setRowError] = useState<string | null>(null);
  // Estável: o modal fecha a si mesmo por efeito quando o cadastro dá certo, e
  // uma função nova a cada render faria esse efeito rodar sem parar.
  const closeModal = useCallback(() => setOpen(false), []);

  function run(action: () => Promise<{ ok?: boolean; error?: string | null }>) {
    setRowError(null);
    start(async () => {
      const result = await action();
      if (!result.ok) setRowError(result.error ?? "Não foi possível concluir. Tente de novo.");
    });
  }

  return (
    <div className="max-w-5xl space-y-8">
      <section aria-labelledby="chaves-titulo">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-[min(100%,18rem)] max-w-prose flex-1">
            <h3 id="chaves-titulo" className="font-display text-lg font-semibold text-white">Chaves cadastradas</h3>
            <p className="mt-1 text-sm leading-relaxed text-white/70">
              Cadastre mais de uma por provedor para ter reserva quando a cota de uma acabar. Também dá para
              ligar serviços compatíveis com a OpenAI, como DeepSeek, OpenRouter e Ollama.
            </p>
          </div>
          <Button onClick={() => setOpen(true)} className="w-full @2xl:w-auto">
            <Plus size={16} aria-hidden />
            Adicionar chave
          </Button>
        </div>

        {rowError && <Alert tone="danger" className="mt-4">{rowError}</Alert>}

        {credentials.length === 0 ? (
          <div className="mt-4 rounded-surface border border-white/10 bg-white/5">
            <EmptyState
              icon={KeyRound}
              title="Nenhuma chave cadastrada"
              description="Por enquanto, a IA usa só as chaves do servidor, listadas abaixo."
            />
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-white/10 rounded-surface border border-white/10 bg-white/5">
            {credentials.map((c) => (
              <CredentialRow
                key={c.id}
                credential={c}
                serverKey={Boolean(serverKeys[c.provider])}
                pending={pending}
                onRelease={() => run(() => clearAiCooldown(c.id))}
                onRemove={() => run(() => removeAiCredential(c.id))}
              />
            ))}
          </ul>
        )}
      </section>

      <ServerKeys keys={serverKeys} />
      <AddCredentialModal open={open} onClose={closeModal} />
    </div>
  );
}

function CredentialRow({ credential: c, serverKey, pending, onRelease, onRemove }: {
  credential: SafeCredential;
  /** O provedor tem chave no servidor para assumir se esta sair. */
  serverKey: boolean;
  pending: boolean;
  onRelease: () => void;
  onRemove: () => void;
}) {
  const cooling = c.cooldownUntil ? untilLabel(c.cooldownUntil) : null;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-ink/5 text-white/70 panel:bg-white/10">
        <KeyRound size={16} />
      </span>
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p className="wrap-anywhere text-sm font-medium text-white">{c.label}</p>
        <p className="text-sm text-white/70">
          {providerLabel(c.provider)} · termina em <span className="font-mono">{c.lastFour}</span>
        </p>
        {/* Sem o motivo à vista, não dá para entender por que a chave não está sendo usada. */}
        {cooling && <p className="mt-1 text-sm text-white/80">Sem cota. Volta a ser usada em {cooling}.</p>}
        {c.lastError && !cooling && <p className="mt-1 wrap-anywhere text-sm text-danger">Última falha: {c.lastError}</p>}
      </div>
      <div className="flex items-center gap-2">
        {cooling && <Button size="sm" variant="outline" disabled={pending} onClick={onRelease}>Usar agora</Button>}
        <ConfirmButton
          size="icon"
          variant="ghost"
          disabled={pending}
          aria-label={`Remover a chave ${c.label}`}
          title="Remover chave"
          confirm={{
            title: `Remover a chave ${c.label}?`,
            description: `${serverKey
              ? "Os modelos que usam esta chave passam a usar a do servidor."
              : "Os modelos que usam esta chave deixam de responder, porque não há outra no servidor."} Para voltar atrás, será preciso cadastrá-la de novo.`,
            confirmLabel: "Remover chave",
            tone: "danger",
          }}
          onConfirm={onRemove}
        >
          <Trash2 size={16} aria-hidden />
        </ConfirmButton>
      </div>
    </li>
  );
}

function ServerKeys({ keys }: { keys: Record<string, boolean> }) {
  const providers = ["gemini", "openai", "grok", "groq"];
  return (
    <section aria-labelledby="servidor-titulo">
      <h3 id="servidor-titulo" className="font-display text-lg font-semibold text-white">Chaves do servidor</h3>
      <p className="mt-1 max-w-prose text-sm text-white/70">Configuradas na instalação. Valem quando o modelo não usa uma chave cadastrada.</p>
      <ul className="mt-4 grid gap-3 @xl:grid-cols-2">
        {providers.map((provider) => (
          <li key={provider} className="flex items-center justify-between gap-3 rounded-surface border border-white/10 bg-white/5 px-4 py-3 text-sm">
            <span className="font-medium text-white">{providerLabel(provider)}</span>
            <span className="inline-flex items-center gap-2 text-white/70">
              {keys[provider]
                ? <CircleCheck size={16} aria-hidden className="text-success" />
                : <CircleDashed size={16} aria-hidden />}
              {keys[provider] ? "Configurada" : "Sem chave"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddCredentialModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, formAction, pending] = useActionState(addAiCredential, null);
  useActionToast(state, pending, { entity: "credencial", gender: "f", action: "create" });
  const [provider, setProvider] = useState("gemini");
  const isCustom = provider === "custom";

  // Fecha sozinho quando gravou: o segredo não volta do servidor, então não há
  // nada para conferir na tela depois do sucesso. Num efeito, e não durante o
  // render — chamar `onClose` no corpo faria setState no componente pai em
  // plena renderização deste.
  const ok = state?.ok;
  useEffect(() => {
    if (ok && open) onClose();
  }, [ok, open, onClose]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adicionar chave de API"
      description="Guardada cifrada no banco. Só os últimos quatro dígitos ficam visíveis depois."
    >
      <form action={formAction} className="space-y-5">
        <div>
          <p className="text-sm font-medium text-white/85">Provedor</p>
          <div className="mt-2">
            <SelectMenu
              name="provider"
              label="Provedor"
              value={provider}
              onChange={setProvider}
              options={PROVIDERS}
            />
          </div>
        </div>

        {/* Só no provedor cadastrado: os embutidos têm URL e modelos no
            código. Digitados, não escolhidos de lista — só o próprio serviço
            sabe o que oferece. */}
        {isCustom && (
          <>
            <Field
              label="URL base da API"
              htmlFor="cred-baseurl"
              hint="Termina antes de /chat/completions. Ex: https://api.deepseek.com/v1"
            >
              <Input
                {...fieldProps("cred-baseurl", { hint: true })}
                name="baseUrl"
                type="url"
                required
                placeholder="https://api.deepseek.com/v1"
              />
            </Field>

            <Field
              label="Nome do modelo"
              htmlFor="cred-model"
              hint="Exatamente como o provedor o chama."
            >
              <Input
                {...fieldProps("cred-model", { hint: true })}
                name="modelId"
                required
                placeholder="deepseek-chat"
                maxLength={120}
              />
            </Field>
          </>
        )}

        <Field
          label="Rótulo"
          htmlFor="cred-label"
          hint="Como você vai reconhecer esta chave na lista."
        >
          <Input
            {...fieldProps("cred-label", { hint: true })}
            name="label"
            placeholder="Ex: Groq conta 2"
            maxLength={60}
          />
        </Field>

        <Field
          label="Chave"
          htmlFor="cred-secret"
          hint="Colada do painel do provedor. Não será exibida de novo."
        >
          <Input
            {...fieldProps("cred-secret", { hint: true })}
            name="secret"
            type="password"
            required
            autoComplete="off"
            placeholder="sk-… / gsk_… / AIza…"
          />
        </Field>

        {state && !state.ok && <Alert tone="danger">{state.error}</Alert>}

        <div className="flex justify-end gap-2 border-t border-white/10 pt-5">
          <Button type="button" variant="ghost" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={pending} loadingLabel="Salvando">
            Salvar chave
          </Button>
        </div>
      </form>
    </Modal>
  );
}
