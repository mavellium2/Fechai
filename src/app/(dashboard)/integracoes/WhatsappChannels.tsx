import type { WhatsappInstance } from "@prisma/client";
import { MessageCircle, ShieldCheck } from "lucide-react";
import { StatusDot } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { isEncryptionConfigured } from "@/lib/crypto";
import { dateLabel } from "@/lib/format";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { embeddedSignupPublicConfig } from "@/modules/whatsapp/embedded-signup-config";
import { metaWebhookUrl, readMetaWebhookSecrets } from "@/modules/whatsapp/meta-config";
import { MetaWhatsappConnect } from "./MetaWhatsappConnect";
import { WhatsappConnect } from "./WhatsappConnect";
import { AttendanceControls } from "./WhatsappControls";

const STATUS_LABEL: Record<string, { label: string; tone: "success" | "warn" | "neutral" }> = {
  disconnected: { label: "Não conectado", tone: "neutral" },
  pending_qr: { label: "Aguardando leitura", tone: "warn" },
  connected: { label: "Conectado", tone: "success" },
};

type Access = { metaWhatsappEnabled: boolean; evolutionWhatsappEnabled: boolean };

/** O estado das duas conexões da unidade, já com as liberações do admin aplicadas. */
export function whatsappChannelsState(instances: WhatsappInstance[], tenant: Access | null) {
  // Uma linha por conexão: o QR code (Evolution) e a API oficial (Meta) podem
  // estar de pé ao mesmo tempo, cada uma com o seu número.
  const metaEnabled = tenant?.metaWhatsappEnabled ?? false;
  const evolutionRow = instances.find((i) => i.provider !== "meta") ?? null;
  // Falha fechada para linhas antigas ou alteradas à mão: sem liberação do
  // admin, nem o cartão da Meta nem um status conectado residual ficam expostos.
  const metaRow = metaEnabled ? (instances.find((i) => i.provider === "meta") ?? null) : null;

  // QR desligado pelo admin: a linha segue `connected` no banco (a sessão do
  // aparelho não é derrubada), mas para a conta o número está fora. Falha
  // fechado — sem status conectado, sem QR e sem "Conectar". O cartão só
  // aparece, com o aviso, para quem já usou o QR; quem nunca conectou não vê nada.
  const evolutionEnabled = tenant?.evolutionWhatsappEnabled ?? true;
  const evolutionDisabledNotice = !evolutionEnabled && Boolean(evolutionRow?.externalId);
  const evolutionConfigured = getWhatsAppProvider("evolution").isConfigured();
  const evolutionStatus = evolutionEnabled ? (evolutionRow?.status ?? "disconnected") : "disconnected";
  const metaStatus = metaRow?.status ?? "disconnected";
  const evolutionConnected = evolutionStatus === "connected";
  const metaConnected = metaStatus === "connected";
  const connected = evolutionConnected || metaConnected;
  const evolutionLabel = STATUS_LABEL[evolutionStatus] ?? { label: evolutionStatus, tone: "neutral" as const };
  const metaLabel = STATUS_LABEL[metaStatus] ?? { label: metaStatus, tone: "neutral" as const };
  const metaSecrets = metaRow ? readMetaWebhookSecrets(metaRow) : null;
  // Sem a Meta liberada a conta tem uma conexão só e o cartão de sempre; com
  // ela, cada conexão ganha o seu cartão. Gerar o QR sozinho ao abrir a tela só
  // vale para quem usa (ou pode usar) o QR: conta que só tem a Meta não cria uma
  // instância na Evolution por visitar a página.
  const autoStartQr = evolutionEnabled && (!metaEnabled || Boolean(evolutionRow?.externalId));
  return {
    metaEnabled, evolutionRow, metaRow, evolutionEnabled, evolutionDisabledNotice, evolutionConfigured, evolutionStatus, metaStatus,
    evolutionConnected, metaConnected, connected, evolutionLabel, metaLabel, metaSecrets, autoStartQr,
  };
}
type ChannelsState = ReturnType<typeof whatsappChannelsState>;

type ChannelsProps = {
  state: ChannelsState;
  tenantId: string;
  unitId: string | undefined;
  inboundLast7: number;
  agentName: string;
  agentEnabled: boolean;
  ignoreGroups: boolean;
};

// Sem WhatsappConnect de propósito: nada de QR nem de botão de conectar.
function EvolutionDisabledCard() {
  return (
    <Card className="md:p-8">
      <CardTitle
        as="h3"
        hintLabel="WhatsApp por QR code"
        hint="Esta conexão foi desativada pelo administrador."
        action={<StatusDot tone="neutral">Desativado</StatusDot>}
      >
        <span className="inline-flex items-center gap-2">
          <MessageCircle size={18} aria-hidden className="text-white/40" />
          Número por QR code
        </span>
      </CardTitle>
      <p className="mt-3 max-w-prose text-sm text-white/60">
        Desativado pelo administrador. O agente não recebe nem envia mensagens por este número
        enquanto isso. Para reativar, fale com o suporte.
      </p>
    </Card>
  );
}

function QrChannelCard({ state, unitId }: Pick<ChannelsProps, "state" | "unitId">) {
  const { evolutionConnected, evolutionLabel, evolutionStatus, evolutionConfigured, autoStartQr, evolutionRow } = state;
  return (
    <Card className="md:p-8">
      <CardTitle
        as="h3"
        hintLabel="WhatsApp por QR code"
        hint={
          evolutionConnected
            ? "Este é o número que seus clientes usam para falar com o agente."
            : "Conecte lendo o código no celular — leva menos de um minuto."
        }
        action={<StatusDot tone={evolutionLabel.tone}>{evolutionLabel.label}</StatusDot>}
      >
        <span className="inline-flex items-center gap-2">
          <MessageCircle size={18} aria-hidden className="text-success" />
          Número por QR code
        </span>
      </CardTitle>

      {/* key={status}: quando desconecta, o componente remonta no estado
          novo (o status é estado local dele e não se atualizaria sozinho). */}
      <WhatsappConnect
        unitId={unitId}
        key={evolutionStatus}
        layout="channel"
        initialStatus={evolutionStatus}
        configured={evolutionConfigured}
        autoStart={autoStartQr}
        connectedSince={
          evolutionConnected && evolutionRow?.updatedAt
            ? dateLabel(evolutionRow.updatedAt)
            : undefined
        }
      />
    </Card>
  );
}

function MetaChannelCard({ state, tenantId, unitId }: Pick<ChannelsProps, "state" | "tenantId" | "unitId">) {
  const { metaConnected, metaLabel, metaRow, metaStatus, metaSecrets } = state;
  return (
    <Card className="md:p-8">
      <CardTitle
        as="h3"
        hintLabel="API oficial da Meta"
        hint={
          metaConnected
            ? "Número oficial: recebe e responde conversas e envia os Disparos."
            : "Conecte com as credenciais da WhatsApp Business Platform."
        }
        action={<StatusDot tone={metaLabel.tone}>{metaLabel.label}</StatusDot>}
      >
        <span className="inline-flex items-center gap-2">
          <ShieldCheck size={18} aria-hidden className="text-iris" />
          API oficial da Meta
        </span>
      </CardTitle>

      <MetaWhatsappConnect
        unitId={unitId}
        embeddedSignup={embeddedSignupPublicConfig()}
        usesEmbeddedSignup={Boolean(metaRow?.metaCoexistenceSync)}
        key={metaStatus}
        connected={metaConnected}
        agentReplies={metaRow?.agentReplies !== false}
        encryptionConfigured={isEncryptionConfigured()}
        hasCredentials={Boolean(
          metaRow?.metaPhoneNumberId &&
            metaRow.metaAccessTokenEncrypted &&
            metaRow.metaAppSecretEncrypted &&
            metaRow.metaVerifyTokenEncrypted,
        )}
        displayPhone={metaRow?.metaDisplayPhone ?? null}
        phoneNumberId={metaRow?.metaPhoneNumberId ?? null}
        businessAccountId={metaRow?.metaBusinessAccountId ?? null}
        webhookUrl={metaWebhookUrl(tenantId)}
        verifyToken={metaSecrets?.verifyToken ?? null}
      />
    </Card>
  );
}

/**
 * Com a API oficial liberada a conta pode ter os dois números de pé. Cada
 * conexão é um cartão com o próprio estado e o próprio "Desconectar" (uma
 * não derruba a outra); o que é da conta — pausar o agente, grupos,
 * bloqueios — fica num cartão só, porque não é de um número.
 */
function BothChannels(props: ChannelsProps) {
  const { state, inboundLast7, agentName, agentEnabled, ignoreGroups } = props;
  const { evolutionEnabled, evolutionDisabledNotice, connected } = state;
  return (
    <section aria-labelledby="whatsapp-numeros" className="space-y-4">
      <div className="space-y-1">
        <h2 id="whatsapp-numeros" className="font-display text-lg font-semibold text-white">
          Números de WhatsApp
        </h2>
        <p className="max-w-prose text-sm text-white/60">
          {evolutionEnabled
            ? "QR code e Meta podem ficar conectados ao mesmo tempo. Com a Meta só para Disparos, as conversas entram apenas pelo QR code."
            : "O agente responde pelo número em que o contato escreveu, e os Disparos saem sempre pelo oficial."}
        </p>
      </div>

      {evolutionEnabled ? (
        <QrChannelCard state={state} unitId={props.unitId} />
      ) : (
        evolutionDisabledNotice && <EvolutionDisabledCard />
      )}

      <MetaChannelCard state={state} tenantId={props.tenantId} unitId={props.unitId} />

      <Card className="space-y-6 md:p-8">
        {connected && (
          <p className="text-sm text-white/70">
            <span className="font-mono tabular-nums text-white">{inboundLast7}</span>{" "}
            {inboundLast7 === 1 ? "mensagem recebida" : "mensagens recebidas"} de clientes nos
            últimos 7 dias, somando os números.
          </p>
        )}
        <AttendanceControls
          agentName={agentName}
          agentEnabled={agentEnabled}
          ignoreGroups={ignoreGroups}
          allNumbers
          as="h3"
        />
      </Card>
    </section>
  );
}

/**
 * A tela tem uma missão só e ela muda com o estado: desconectada, o código
 * é o assunto inteiro; conectada, nada disso é útil e o card vira painel de
 * saúde do canal (quem decide isso é o WhatsappConnect).
 */
function SingleChannel({ state, unitId, inboundLast7, agentName, agentEnabled, ignoreGroups }: ChannelsProps) {
  const { evolutionConnected, evolutionLabel, evolutionStatus, evolutionConfigured, evolutionRow } = state;
  return (
    <Card className="md:p-8">
      <CardTitle
        hintLabel="WhatsApp"
        hint={
          evolutionConnected
            ? "Este é o número que seus clientes usam para falar com o agente."
            : "Leva menos de um minuto — o código é gerado assim que a página abre."
        }
        action={<StatusDot tone={evolutionLabel.tone}>{evolutionLabel.label}</StatusDot>}
      >
        <span className="inline-flex items-center gap-2">
          <MessageCircle size={18} aria-hidden className="text-success" />
          WhatsApp
        </span>
      </CardTitle>

      {/* key={status}: quando desconecta, o WhatsappConnect remonta no estado
          novo (o status é estado local dele e não se atualizaria sozinho). */}
      <WhatsappConnect
        unitId={unitId}
        key={evolutionStatus}
        initialStatus={evolutionStatus}
        configured={evolutionConfigured}
        connectedSince={
          evolutionConnected && evolutionRow?.updatedAt
            ? dateLabel(evolutionRow.updatedAt)
            : undefined
        }
        inboundLast7={evolutionConnected ? inboundLast7 : undefined}
        agentName={agentName}
        agentEnabled={agentEnabled}
        ignoreGroups={ignoreGroups}
      />
    </Card>
  );
}

export function WhatsappChannels(props: ChannelsProps) {
  const { metaEnabled, evolutionEnabled, evolutionDisabledNotice } = props.state;
  if (metaEnabled) return <BothChannels {...props} />;
  if (evolutionEnabled) return <SingleChannel {...props} />;
  // Sem a Meta e com o QR desligado a conta não tem número nenhum: nada de
  // controles do atendimento, só o aviso (e nenhum aviso para quem nunca
  // conectou o QR).
  return evolutionDisabledNotice ? <EvolutionDisabledCard /> : null;
}
