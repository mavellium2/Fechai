"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { OPEN_NUMBER_RULES } from "./whatsapp-rules-event";
import { useRouter } from "next/navigation";
import { Bot, Power, Unplug, Users } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { disconnectWhatsapp, setWhatsappAgentReplies, setWhatsappIgnoreGroups, setWhatsappNumberIgnoreGroups } from "./whatsapp-control-actions";
import { useAgentEnabled, useOptimisticSwitch } from "./AgentStatusToggle";
import {
  agentStatusEffect,
  agentStatusLabel,
  agentStatusTitle,
  ignoreGroupsEffect,
  ignoreGroupsTitle,
} from "./agent-status";

type ActionResult = { ok: boolean; error?: string; info?: string };

/**
 * Controles do canal enquanto o número está conectado: pausar/retomar o agente
 * (o mesmo `enabled` da página de agentes), ignorar grupos e desconectar.
 * São três "desligamentos" diferentes e cada um merece seu próprio botão:
 * pausar cala o agente mantendo o WhatsApp, ignorar grupos filtra o que entra,
 * e desconectar derruba o canal inteiro.
 *
 * Com a API oficial liberada a conta tem duas conexões, e as duas metades
 * deste bloco deixam de andar juntas: pausar e ignorar grupos valem para a conta
 * toda (`AttendanceControls`, num cartão só), enquanto desconectar é de UMA
 * conexão (`DisconnectControl`, dentro do cartão dela). Sem a liberação, o
 * `WhatsappControls` abaixo junta as duas como sempre foi.
 */
export function WhatsappControls({
  connected,
  provider = "evolution",
  agentName,
  agentEnabled,
  ignoreGroups,
  unitId,
}: {
  /** true quando o número está conectado (desconectar só faz sentido aí). */
  connected: boolean;
  provider?: "evolution" | "meta";
  agentName: string;
  agentEnabled: boolean;
  ignoreGroups: boolean;
  /** SEG-07: a unidade do número; sem ela, a principal. */
  unitId?: string;
}) {
  return (
    <div className="space-y-4 border-t border-white/10 pt-6">
      <AttendanceControls
        agentName={agentName}
        agentEnabled={agentEnabled}
        ignoreGroups={ignoreGroups}
        showGroups={provider === "evolution"}
      />
      {connected && (
        <DisconnectControl provider={provider} unitId={unitId} className="border-t border-white/10 pt-4" />
      )}
    </div>
  );
}

/** Estado de uma ação de servidor com a mensagem que ela devolve. */
function useControlAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function run(action: () => Promise<ActionResult>, onSuccess?: (res: ActionResult) => void) {
    setError(null);
    setInfo(null);
    start(async () => {
      const res = await action();
      if (res.ok) {
        setInfo(res.info ?? "Pronto.");
        onSuccess?.(res);
      } else {
        setError(res.error ?? "Não foi possível completar a ação.");
      }
      router.refresh();
    });
  }

  return { router, pending, error, info, setError, setInfo, run };
}

/**
 * "Regras da conta": pausar/retomar o agente e ignorar grupos. Valem para a conta
 * inteira — `Agent.enabled` e `Tenant.whatsappIgnoreGroups` não são de um número —,
 * então com as duas conexões este bloco fala de todos eles.
 */
export function AttendanceControls({
  agentName,
  agentEnabled,
  ignoreGroups,
  showGroups = true,
  showAgent = true,
  allNumbers = false,
  as: Heading = "h2",
}: {
  agentName: string;
  agentEnabled: boolean;
  ignoreGroups: boolean;
  /** Ignorar grupos só existe no número conectado por QR code. */
  showGroups?: boolean;
  /** O interruptor do agente já aparece no resumo da tela: a tela pode escondê-lo aqui. */
  showAgent?: boolean;
  /** A conta tem as duas conexões: o texto fala de "todos os números conectados". */
  allNumbers?: boolean;
  /** Nível do título, para caber na hierarquia de quem o hospeda. */
  as?: "h2" | "h3";
}) {
  const agent = useAgentEnabled(agentEnabled);
  const groups = useOptimisticSwitch(ignoreGroups, setWhatsappIgnoreGroups, "regra de grupos");
  const enabled = agent.value;
  const ignore = groups.value;

  return (
    <section className="space-y-4 [&>*+*]:border-t [&>*+*]:border-white/10 [&>*+*]:pt-4" aria-label="Regras da conta">
      <div>
        <Heading className="font-display text-base font-semibold text-white">Regras da conta</Heading>
        {allNumbers && (
          <p className="mt-0.5 text-xs text-white/70">Valem para todos os números conectados.</p>
        )}
      </div>

      {showAgent && <RuleRow
        icon={<Power size={18} />}
        tone={enabled ? "ok" : "off"}
        title={agentStatusTitle(agentName, enabled)}
        descId="whatsapp-pause-desc"
        description={agentStatusEffect(enabled, allNumbers)}
        checked={enabled}
        pending={agent.pending}
        onChange={agent.toggle}
        label={agentStatusLabel(enabled)}
      />}

      {showGroups && (
        <RuleRow
          icon={<Users size={18} />}
          tone="neutral"
          title={ignoreGroupsTitle(ignore)}
          descId="whatsapp-groups-desc"
          description={ignoreGroupsEffect(ignore, allNumbers)}
          checked={ignore}
          pending={groups.pending}
          onChange={groups.toggle}
          label={`Ignorar grupos ${ignore ? "ligado" : "desligado"}`}
        />
      )}
    </section>
  );
}

export type NumberRulesItem = { slot: number; name: string; ignoreGroups: boolean };

/**
 * "Regras do número" (QR code): o mesmo cartão de regras, valendo para UM número.
 * Com vários, um seletor escolhe qual. Hoje a regra é "Grupos ignorados"; a
 * vazia herda o padrão da conta, já resolvido por quem monta a lista.
 */
export function NumberRules({ unitId, numbers, as: Heading = "h2" }: { unitId?: string; numbers: NumberRulesItem[]; as?: "h2" | "h3" }) {
  const [slot, setSlot] = useState(numbers[0]?.slot ?? 0);
  const current = numbers.find((n) => n.slot === slot) ?? numbers[0];
  const ref = useRef<HTMLElement>(null);
  // O ícone "Regras" da linha do número pede este cartão naquele número.
  useEffect(() => {
    const open = (event: Event) => {
      setSlot((event as CustomEvent<number>).detail);
      ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    window.addEventListener(OPEN_NUMBER_RULES, open);
    return () => window.removeEventListener(OPEN_NUMBER_RULES, open);
  }, []);
  if (!current) return null;
  return (
    <section ref={ref} className="space-y-4 [&>*+*]:border-t [&>*+*]:border-white/10 [&>*+*]:pt-4" aria-label="Regras do número">
      <div className="space-y-2">
        <Heading className="font-display text-base font-semibold text-white">Regras do número</Heading>
        {numbers.length > 1 ? (
          <select
            aria-label="Número"
            value={current.slot}
            onChange={(e) => setSlot(Number(e.target.value))}
            className="w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-iris"
          >
            {numbers.map((n) => (
              <option key={n.slot} value={n.slot} className="text-ink">{n.name}</option>
            ))}
          </select>
        ) : (
          <p className="text-xs text-white/70">{current.name}</p>
        )}
      </div>
      {/* key: trocar de número remonta a regra com o valor daquele número. */}
      <GroupsRule key={`${current.slot}-${current.ignoreGroups}`} unitId={unitId} slot={current.slot} ignoreGroups={current.ignoreGroups} />
    </section>
  );
}

function GroupsRule({ unitId, slot, ignoreGroups }: { unitId?: string; slot: number; ignoreGroups: boolean }) {
  const groups = useOptimisticSwitch(ignoreGroups, (next) => setWhatsappNumberIgnoreGroups(unitId, slot, next), "regra de grupos");
  return (
    <RuleRow
      icon={<Users size={18} />}
      tone="neutral"
      title={ignoreGroupsTitle(groups.value)}
      descId="whatsapp-number-groups-desc"
      description={ignoreGroupsEffect(groups.value, false)}
      checked={groups.value}
      pending={groups.pending}
      onChange={groups.toggle}
      label={`Ignorar grupos ${groups.value ? "ligado" : "desligado"}`}
    />
  );
}

/** Uma regra: ícone, título, uma linha com o efeito concreto e o interruptor. */
function RuleRow({
  icon,
  tone,
  title,
  descId,
  description,
  checked,
  pending,
  onChange,
  label,
}: {
  icon: ReactNode;
  tone: "ok" | "off" | "neutral";
  title: string;
  descId: string;
  description: string;
  checked: boolean;
  pending: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
          tone === "ok" && "bg-success/20 text-success",
          tone === "off" && "bg-danger/20 text-danger",
          tone === "neutral" && "bg-iris/15 text-iris",
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-white">{title}</p>
        <p id={descId} className="mt-0.5 text-xs leading-relaxed text-white/70">
          {description}
        </p>
      </div>
      <div className="shrink-0 pt-1">
        <Switch
          checked={checked}
          onCheckedChange={onChange}
          disabled={pending}
          label={label}
          describedBy={descId}
        />
      </div>
    </div>
  );
}

/**
 * O agente responde por ESTA conexão? Desligado, o número só recebe: quem
 * escreve entra em Conversas para a equipe, sem resposta nem follow-up
 * automático. É o que deixa a Meta só para Disparos enquanto o QR atende.
 */
export function AgentRepliesControl({
  provider,
  agentReplies,
  className,
  unitId,
}: {
  provider: "evolution" | "meta";
  agentReplies: boolean;
  className?: string;
  /** SEG-07: a unidade do número; sem ela, a principal. */
  unitId?: string;
}) {
  const [on, setOn] = useState(agentReplies);
  const { pending, error, info, run } = useControlAction();
  const descId = `whatsapp-replies-desc-${provider}`;

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
              on ? "bg-success/20 text-success" : "bg-white/10 text-white/60"
            }`}
          >
            <Bot size={18} />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-white">
              {on ? "O agente responde por este número" : provider === "meta" ? "Este número só faz disparos" : "O agente não responde por este número"}
            </p>
            <p id={descId} className="mt-0.5 max-w-prose text-sm text-white/65">
              {provider === "meta"
                ? on
                  ? "Desligue para usar a Meta só nos Disparos e receber as conversas apenas pelo QR code."
                  : "A Meta envia os Disparos e acompanha a entrega. Textos, áudios e mensagens da equipe entram em Conversas apenas pelo QR code, que precisa estar conectado."
                : "As mensagens entram em Conversas para a equipe. A chave controla apenas a resposta automática do agente neste número."}
            </p>
          </div>
        </div>
        <Switch
          checked={on}
          onCheckedChange={(next) =>
            run(() => setWhatsappAgentReplies(provider, next, unitId), () => setOn(next))
          }
          loading={pending}
          disabled={pending}
          label={`Agente neste número ${on ? "ligado" : "desligado"}`}
          describedBy={descId}
        />
      </div>

      <FormFeedback error={error} info={info} />
    </div>
  );
}

/**
 * Desconectar UMA das conexões. A outra segue atendendo, e o texto diz qual
 * está saindo — com dois números, "desconectar o número" seria ambíguo.
 */
export function DisconnectControl({
  provider,
  className,
  unitId,
}: {
  provider: "evolution" | "meta";
  className?: string;
  /** SEG-07: a unidade do número; sem ela, a principal. */
  unitId?: string;
}) {
  const { pending, error, info, setError, setInfo, router } = useControlAction();
  const meta = provider === "meta";

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger/15 text-danger"
          >
            <Unplug size={18} />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-white">Desconectar número</p>
            <p id={`whatsapp-disconnect-desc-${provider}`} className="mt-0.5 max-w-prose text-sm text-white/65">
              {meta
                ? "O fechai para de enviar e processar mensagens deste número. As credenciais ficam salvas para uma reconexão rápida."
                : "O WhatsApp sai do ar e para de receber mensagens. Para voltar, conecte o número de novo com um novo código."}
            </p>
          </div>
        </div>
        <ConfirmButton
          variant="destructive"
          confirm={{
            title: "Desconectar o número?",
            description: meta
              ? "O fechai deixa de processar este número. O cadastro do telefone na Meta não será removido."
              : "O WhatsApp sai do ar e para de receber mensagens. O agente volta a atender quando você conectar o número de novo.",
            confirmLabel: "Desconectar",
            tone: "danger",
          }}
          onConfirm={async () => {
            const res = await disconnectWhatsapp(provider, unitId);
            if (res.ok) {
              setError(null);
              setInfo(res.info ?? "WhatsApp desconectado.");
            } else {
              setError(res.error ?? "Não foi possível desconectar.");
            }
            router.refresh();
          }}
          disabled={pending}
        >
          Desconectar
        </ConfirmButton>
      </div>

      <FormFeedback error={error} info={info} />
    </div>
  );
}
