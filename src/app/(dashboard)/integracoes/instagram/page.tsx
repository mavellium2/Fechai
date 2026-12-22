import type { Metadata } from "next";
import { AtSign, CalendarClock, ShieldCheck } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { dateLabel } from "@/lib/format";
import { instagramAppConfig } from "@/modules/instagram/config";
import { getInstagramStatus } from "@/modules/instagram/connection";
import { daysUntil, INSTAGRAM_TOKEN_WARN_DAYS } from "@/modules/integrations/overview";
import { listUnits } from "@/modules/units/units";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { cn } from "@/lib/utils";
import { IntegrationShell } from "../_components/IntegrationShell";
import { instagramUnitHref, resolveUnit, showUnitSwitcher } from "../_lib/unit";
import { InstagramDisconnectControl, InstagramRepliesControl } from "./InstagramControls";
import { instagramErrorMessage } from "./messages";

export const metadata: Metadata = { title: "Instagram · Integrações" };

const CONNECT_URL = "/api/integrations/instagram/connect";

export default async function InstagramIntegrationPage({
  searchParams,
}: {
  searchParams: Promise<{ unidade?: string; conectado?: string; erro?: string }>;
}) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const { unidade, conectado, erro } = await searchParams;

  const units = await listUnits(tenantId);
  const unit = resolveUnit(units, unidade);
  const unitId = unit?.id;
  const isMainUnit = unitId === units[0]?.id;
  const configured = instagramAppConfig() !== null;
  const connection = configured ? (await getInstagramStatus(tenantId, unitId)).connection : null;
  const status = connection
    ? { ...connection, connected: connection.status !== "disconnected" }
    : null;

  const connected = status?.connected === true;
  const hasError = status?.status === "error";
  const daysLeft = daysUntil(status?.tokenExpiresAt ?? null);
  const expiring = connected && daysLeft !== null && daysLeft <= INSTAGRAM_TOKEN_WARN_DAYS;
  const needsReconnect = connected && (hasError || expiring);
  // A unidade vai junto só quando não é a principal (a conexão usa a principal por padrão).
  const connectHref = !isMainUnit && unitId ? `${CONNECT_URL}?unitId=${encodeURIComponent(unitId)}` : CONNECT_URL;

  const errorText = instagramErrorMessage(erro);
  const justConnected = conectado === "1" && !errorText;

  const connectLink = (label: string, variant: "default" | "outline" = "default") => (
    // <a> simples: é uma rota do servidor que redireciona para o Instagram, não uma página do app.
    <a href={connectHref} className={cn(buttonVariants({ variant }))}>
      {label}
    </a>
  );

  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      title="Instagram Direct"
      hint={
        connected
          ? "Seu agente responde as mensagens do Direct. Aqui você acompanha a conexão."
          : "Conecte a conta do Instagram para o agente atender também no Direct."
      }
    >
      {showUnitSwitcher(units) && unit && (
        <FilterTabs
          options={units.map((u) => ({ key: u.id, label: u.name }))}
          active={unit.id}
          href={(id) => instagramUnitHref(units, id)}
          label="Unidade"
        />
      )}

      {justConnected && (
        <Alert tone="success" title="Instagram conectado">
          Pronto! O agente já pode responder as mensagens do Direct.
        </Alert>
      )}
      {errorText && (
        <Alert tone="danger" title="Não foi possível conectar">
          {errorText}
        </Alert>
      )}

      {!configured ? (
        <Card className="md:p-8">
          <CardTitle as="h2" action={<StatusDot tone="neutral">Indisponível</StatusDot>}>
            <span className="inline-flex items-center gap-2">
              <AtSign size={18} aria-hidden className="text-white/40" />
              Instagram Direct
            </span>
          </CardTitle>
          <p className="mt-3 max-w-prose text-sm text-white/60">
            O Instagram ainda não está disponível nesta instalação: falta uma configuração do servidor. Fale com o
            suporte para ativar.
          </p>
        </Card>
      ) : connected && status ? (
        <Card className="space-y-6 md:p-8">
          <CardTitle
            as="h2"
            hint="Conta que seus clientes usam para falar com o agente."
            action={
              needsReconnect ? (
                <StatusDot tone="warn">Atenção</StatusDot>
              ) : (
                <StatusDot tone="success">Conectado</StatusDot>
              )
            }
          >
            <span className="inline-flex items-center gap-2">
              <AtSign size={18} aria-hidden className="text-iris" />
              {status.igUsername ? `@${status.igUsername}` : "Conta do Instagram"}
            </span>
          </CardTitle>

          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            {status.connectedAt && (
              <div>
                <dt className="text-white/60">Conectado desde</dt>
                <dd className="mt-0.5 font-medium text-white">{dateLabel(status.connectedAt)}</dd>
              </div>
            )}
            {status.tokenExpiresAt && (
              <div>
                <dt className="text-white/60">Acesso válido até</dt>
                <dd className="mt-0.5 font-medium text-white">{dateLabel(status.tokenExpiresAt)}</dd>
              </div>
            )}
          </dl>

          {needsReconnect && (
            <Alert tone="warn" title={hasError ? "O Instagram recusou o acesso" : "O acesso está perto de vencer"}>
              <p>
                {hasError
                  ? "O agente não consegue responder o Direct até você reconectar."
                  : daysLeft !== null && daysLeft <= 0
                    ? "O acesso venceu e o agente não consegue responder o Direct."
                    : `O acesso vence em ${daysLeft} ${daysLeft === 1 ? "dia" : "dias"}. Reconecte para não interromper o atendimento.`}
              </p>
              <div className="mt-3">{connectLink("Reconectar")}</div>
            </Alert>
          )}

          <div className="space-y-6 border-t border-white/10 pt-6">
            <InstagramRepliesControl agentReplies={status.agentReplies} unitId={unitId} />
            <div className="border-t border-white/10 pt-6">
              <InstagramDisconnectControl unitId={unitId} />
            </div>
          </div>

          <p className="flex items-start gap-2 border-t border-white/10 pt-4 text-xs text-white/60">
            <CalendarClock size={14} aria-hidden className="mt-0.5 shrink-0" />
            O agente só responde até 24 horas depois da última mensagem do cliente.
          </p>
        </Card>
      ) : (
        <Card className="space-y-6 md:p-8">
          <CardTitle as="h2" action={<StatusDot tone="neutral">Não conectado</StatusDot>}>
            <span className="inline-flex items-center gap-2">
              <AtSign size={18} aria-hidden className="text-white/60" />
              Instagram Direct
            </span>
          </CardTitle>

          <p className="max-w-prose text-sm text-white/75">
            O agente responde as mensagens que chegam no Direct do seu Instagram, com a mesma personalidade e a mesma
            base de conhecimento do WhatsApp. Tudo aparece em Conversas.
          </p>

          <section aria-labelledby="ig-requisitos" className="space-y-3">
            <h3 id="ig-requisitos" className="font-display text-base font-semibold text-white">
              Antes de conectar
            </h3>
            <ol className="max-w-prose list-decimal space-y-2 pl-5 text-sm text-white/75">
              <li>
                Use uma conta <strong className="font-medium text-white">profissional</strong> do Instagram (comercial
                ou criador). Conta pessoal não funciona.
              </li>
              <li>
                No Instagram, abra <strong className="font-medium text-white">Configurações → Privacidade →
                Mensagens</strong> e ative <strong className="font-medium text-white">Permitir acesso às
                mensagens</strong>.
              </li>
              <li>Clique em Conectar Instagram e aceite as permissões que o Instagram mostrar.</li>
            </ol>
          </section>

          <Alert tone="info" title="Regra das 24 horas">
            O agente só responde até 24 horas depois da última mensagem do cliente. Não é possível puxar conversa por
            aqui: Disparos e follow-up não funcionam no Instagram.
          </Alert>

          <div className="flex flex-wrap items-center gap-4">
            {connectLink("Conectar Instagram")}
            <span className="inline-flex items-center gap-1.5 text-xs text-white/60">
              <ShieldCheck size={14} aria-hidden />
              Você será levado ao Instagram para autorizar e volta para esta tela.
            </span>
          </div>
        </Card>
      )}
    </IntegrationShell>
  );
}
