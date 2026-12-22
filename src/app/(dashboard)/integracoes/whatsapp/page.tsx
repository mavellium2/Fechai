import type { Metadata } from "next";
import { MessageCircle, ShieldCheck } from "lucide-react";
import { requireSession, requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { isEncryptionConfigured } from "@/lib/crypto";
import { dateLabel } from "@/lib/format";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { metaWebhookUrl, readMetaWebhookSecrets } from "@/modules/whatsapp/meta-config";
import { embeddedSignupPublicConfig } from "@/modules/whatsapp/embedded-signup-config";
import { readHistoryRecovery } from "@/modules/whatsapp/history-recovery";
import { listUnits } from "@/modules/units/units";
import { buildWhatsappSummary } from "@/modules/integrations/whatsapp-summary";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { WhatsappConnect } from "../WhatsappConnect";
import { MetaWhatsappConnect } from "../MetaWhatsappConnect";
import { AttendanceControls } from "../WhatsappControls";
import { WhatsappHistoryRecovery } from "../WhatsappHistoryRecovery";
import { WhatsappSummary } from "../WhatsappSummary";
import { IntegrationShell } from "../_components/IntegrationShell";
import { instancesOfUnit, resolveUnit, showUnitSwitcher, whatsappUnitHref } from "../_lib/unit";

export const metadata: Metadata = { title: "WhatsApp · Integrações" };

const STATUS_LABEL: Record<string, { label: string; tone: "success" | "warn" | "neutral" }> = {
  disconnected: { label: "Não conectado", tone: "neutral" },
  pending_qr: { label: "Aguardando leitura", tone: "warn" },
  connected: { label: "Conectado", tone: "success" },
};

export default async function WhatsappIntegrationPage({
  searchParams,
}: {
  searchParams: Promise<{ unidade?: string }>;
}) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const actualSession = await requireSession();
  const { unidade } = await searchParams;

  const since = new Date(new Date().getTime() - 7 * 86_400_000);
  const [allInstances, inboundLast7, tenant, agent, units] = await Promise.all([
    prisma.whatsappInstance.findMany({ where: { tenantId } }),
    prisma.message.count({
      where: { role: "user", createdAt: { gte: since }, conversation: { tenantId } },
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        whatsappIgnoreGroups: true,
        metaWhatsappEnabled: true,
        evolutionWhatsappEnabled: true,
      },
    }),
    prisma.agent.findFirst({
      where: { tenantId, archived: false },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { name: true, enabled: true },
    }),
    // SEG-07: cada unidade tem os próprios números. A principal vem primeiro.
    listUnits(tenantId),
  ]);
  const unit = resolveUnit(units, unidade);
  const unitId = unit?.id;
  const instances = instancesOfUnit(allInstances, units, unitId);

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
  // Gerar o QR sozinho ao abrir a tela só vale para quem usa (ou pode usar) o
  // QR: conta que só tem a Meta não cria uma instância na Evolution por visitar a página.
  const autoStartQr = evolutionEnabled && (!metaEnabled || Boolean(evolutionRow?.externalId));
  const agentName = agent?.name ?? "Agente";
  const agentEnabled = agent?.enabled ?? false;
  const ignoreGroups = tenant?.whatsappIgnoreGroups ?? true;
  const showRules = metaEnabled || evolutionEnabled;
  const summary = buildWhatsappSummary({
    evolutionEnabled,
    metaEnabled,
    evolutionRow,
    metaRow,
    inboundLast7,
    agentEnabled,
  });
  // Com mais de uma unidade, o título diz de qual é o número.
  const unitSuffix = showUnitSwitcher(units) && unit ? ` · ${unit.name}` : "";
  // Cartão conectado pesa menos: o que pede ação é o desconectado.
  const cardClass = (isConnected: boolean) =>
    isConnected ? "p-5 md:p-6" : "border-white/20 md:p-8";

  // Sem WhatsappConnect de propósito: nada de QR nem de botão de conectar.
  const evolutionDisabledCard = (
    <Card id="whatsapp-qr" className="scroll-mt-6 md:p-8">
      <CardTitle
        as="h3"
        hintLabel="WhatsApp por QR code"
        hint="Esta conexão foi desativada pelo administrador."
        action={<StatusDot tone="neutral">Desativado</StatusDot>}
      >
        <span className="inline-flex items-center gap-2">
          <MessageCircle size={18} aria-hidden className="text-white/40" />
          Número por QR code{unitSuffix}
        </span>
      </CardTitle>
      <p className="mt-3 max-w-prose text-sm text-white/60">
        Desativado pelo administrador. O agente não recebe nem envia mensagens por este número
        enquanto isso. Para reativar, fale com o suporte.
      </p>
    </Card>
  );

  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      title="WhatsApp"
      hint={
        connected
          ? "Seu agente já responde no WhatsApp. Aqui você acompanha a conexão e as regras do atendimento."
          : "Conecte o número onde seu agente atende."
      }
    >
      {showUnitSwitcher(units) && unit && (
        // SEG-07: cada unidade conecta os próprios números. Quem tem uma só
        // unidade não vê esta escolha.
        <FilterTabs
          options={units.map((u) => ({ key: u.id, label: u.name }))}
          active={unit.id}
          href={(id) => whatsappUnitHref(units, id)}
          label="Unidade"
        />
      )}

      <WhatsappSummary summary={summary} agentName={agentName} agentEnabled={agentEnabled} />

      {actualSession.user.role === "SUPERADMIN" && evolutionEnabled && evolutionRow?.externalId && (
        <WhatsappHistoryRecovery initial={await readHistoryRecovery(tenantId)} />
      )}

      {evolutionEnabled && !evolutionConfigured && (
        <Alert tone="warn" title="Conexão indisponível neste ambiente">
          A conexão por QR code ainda não foi configurada neste ambiente. Fale com o suporte.
        </Alert>
      )}

      <section
        aria-label={metaEnabled ? "Números de WhatsApp" : "Conexão do WhatsApp"}
        className="space-y-4"
      >
        {metaEnabled && (
          <h2 className="font-display text-lg font-semibold text-white">Números de WhatsApp</h2>
        )}

        {evolutionEnabled ? (
          <Card id="whatsapp-qr" className={`scroll-mt-6 ${cardClass(evolutionConnected)}`}>
            <CardTitle
              as="h3"
              hintLabel="WhatsApp por QR code"
              hintInline
              hint="Rápido: usa o seu número atual do WhatsApp. Atende conversas e grupos."
              action={<StatusDot tone={evolutionLabel.tone}>{evolutionLabel.label}</StatusDot>}
            >
              <span className="inline-flex items-center gap-2">
                <MessageCircle size={18} aria-hidden className="text-success" />
                Número por QR code{unitSuffix}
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
                evolutionConnected && evolutionRow?.updatedAt ? dateLabel(evolutionRow.updatedAt) : undefined
              }
            />
          </Card>
        ) : (
          evolutionDisabledNotice && evolutionDisabledCard
        )}

        {metaEnabled && (
          <Card id="whatsapp-meta" className={`scroll-mt-6 ${cardClass(metaConnected)}`}>
            <CardTitle
              as="h3"
              hintLabel="API oficial da Meta"
              hintInline
              hint="Oficial: é por ele que saem os Disparos. Também atende conversas, em número próprio."
              action={<StatusDot tone={metaLabel.tone}>{metaLabel.label}</StatusDot>}
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck size={18} aria-hidden className="text-iris" />
                API oficial da Meta{unitSuffix}
              </span>
            </CardTitle>

            <MetaWhatsappConnect
              unitId={unitId}
              embeddedSignup={embeddedSignupPublicConfig()}
              usesEmbeddedSignup={Boolean(metaRow?.metaCoexistenceSync)}
              key={metaStatus}
              connected={metaConnected}
              connectedSince={metaConnected && metaRow?.updatedAt ? dateLabel(metaRow.updatedAt) : undefined}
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
        )}
      </section>

      {showRules && (
        /*
          O que é da conta — pausar o agente, grupos, bloqueios — não é de um
          número: fica num bloco próprio, depois das conexões.
        */
        <section aria-labelledby="whatsapp-regras" className="space-y-3">
          <h2 id="whatsapp-regras" className="font-display text-lg font-semibold text-white">
            Regras da conta
          </h2>
          <Card className="space-y-6 md:p-8">
            <AttendanceControls
              agentName={agentName}
              agentEnabled={agentEnabled}
              ignoreGroups={ignoreGroups}
              allNumbers={metaEnabled}
              as="h3"
            />
          </Card>
        </section>
      )}
    </IntegrationShell>
  );
}
