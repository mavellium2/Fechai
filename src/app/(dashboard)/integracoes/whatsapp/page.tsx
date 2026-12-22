import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { requireSession, requirePagePermission } from "@/lib/session";
import { dateLabel } from "@/lib/format";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { readHistoryRecovery } from "@/modules/inbound/history-recovery";
import { buildWhatsappSummary } from "@/modules/integrations/whatsapp-summary";
import { loadWhatsappPageData } from "@/modules/integrations/whatsapp-page-data";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { WhatsappConnect } from "../WhatsappConnect";
import { AttendanceControls } from "../WhatsappControls";
import { WhatsappHistoryRecovery } from "../WhatsappHistoryRecovery";
import { WhatsappSummary } from "../WhatsappSummary";
import { IntegrationShell } from "../_components/IntegrationShell";
import { showUnitSwitcher, whatsappUnitHref } from "../_lib/unit";

export const metadata: Metadata = { title: "WhatsApp por QR code · Integrações" };

const STATUS_LABEL: Record<string, { label: string; tone: "success" | "warn" | "neutral" }> = {
  disconnected: { label: "Não conectado", tone: "neutral" },
  pending_qr: { label: "Aguardando leitura", tone: "warn" },
  connected: { label: "Conectado", tone: "success" },
};

/** WhatsApp por QR code (não oficial). A API oficial da Meta tem página própria. */
export default async function WhatsappQrPage({ searchParams }: { searchParams: Promise<{ unidade?: string }> }) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const actualSession = await requireSession();
  const { unidade } = await searchParams;
  const data = await loadWhatsappPageData(tenantId, unidade);
  const { units, unit, unitId, evolutionRow, evolutionEnabled, agentName, agentEnabled } = data;

  // QR desligado pelo admin: a linha segue `connected` no banco (a sessão do
  // aparelho não é derrubada), mas para a conta o número está fora. Falha
  // fechado — sem status conectado, sem QR e sem "Conectar". O cartão só
  // aparece, com o aviso, para quem já usou o QR; quem nunca conectou não vê nada.
  const evolutionDisabledNotice = !evolutionEnabled && Boolean(evolutionRow?.externalId);
  const evolutionConfigured = getWhatsAppProvider("evolution").isConfigured();
  const evolutionStatus = evolutionEnabled ? (evolutionRow?.status ?? "disconnected") : "disconnected";
  const evolutionConnected = evolutionStatus === "connected";
  const evolutionLabel = STATUS_LABEL[evolutionStatus] ?? { label: evolutionStatus, tone: "neutral" as const };
  // Gerar o QR sozinho ao abrir a tela só vale para quem usa (ou pode usar) o QR.
  const autoStartQr = evolutionEnabled && (!data.metaEnabled || Boolean(evolutionRow?.externalId));
  // O resumo desta tela fala só do QR code.
  const summary = buildWhatsappSummary({
    evolutionEnabled, metaEnabled: false, evolutionRow, metaRow: null,
    inboundLast7: data.inboundLast7, agentEnabled,
  });
  const unitSuffix = showUnitSwitcher(units) && unit ? ` · ${unit.name}` : "";

  return (
    <IntegrationShell tenantId={tenantId} impersonating={member.impersonating} guide="whatsapp">
      {showUnitSwitcher(units) && unit && (
        // SEG-07: cada unidade conecta os próprios números.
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

      {evolutionEnabled ? (
        <Card id="whatsapp-qr" className={`scroll-mt-6 ${evolutionConnected ? "p-5 md:p-6" : "border-white/20 md:p-8"}`}>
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
            connectedSince={evolutionConnected && evolutionRow?.updatedAt ? dateLabel(evolutionRow.updatedAt) : undefined}
          />
        </Card>
      ) : evolutionDisabledNotice ? (
        // Sem WhatsappConnect de propósito: nada de QR nem de botão de conectar.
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
      ) : null}

      {evolutionEnabled && (
        <section aria-labelledby="whatsapp-regras" className="space-y-3">
          <h2 id="whatsapp-regras" className="font-display text-lg font-semibold text-white">Regras da conta</h2>
          <Card className="space-y-6 md:p-8">
            <AttendanceControls
              agentName={agentName}
              agentEnabled={agentEnabled}
              ignoreGroups={data.ignoreGroups}
              allNumbers={data.metaEnabled}
              as="h3"
            />
          </Card>
        </section>
      )}
    </IntegrationShell>
  );
}
