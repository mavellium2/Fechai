import type { Metadata } from "next";
import { requireSession, requirePagePermission } from "@/lib/session";
import { dateLabel } from "@/lib/format";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { readHistoryRecovery } from "@/modules/inbound/history-recovery";
import { loadWhatsappPageData } from "@/modules/integrations/whatsapp-page-data";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { WhatsappConnect } from "../WhatsappConnect";
import { AttendanceControls } from "../WhatsappControls";
import { WhatsappHistoryRecovery } from "../WhatsappHistoryRecovery";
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
  const unitSuffix = showUnitSwitcher(units) && unit ? ` · ${unit.name}` : "";

  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      guide="whatsapp"
      connected={evolutionConnected}
      aside={evolutionEnabled ? (
        <Card className="p-5">
          <AttendanceControls
            agentName={agentName}
            agentEnabled={agentEnabled}
            ignoreGroups={data.ignoreGroups}
            allNumbers={data.metaEnabled}
            as="h2"
          />
        </Card>
      ) : undefined}
      status={<StatusDot tone={evolutionLabel.tone}>{evolutionLabel.label}</StatusDot>}
    >
      {showUnitSwitcher(units) && unit && (
        // SEG-07: cada unidade conecta os próprios números.
        <FilterTabs
          options={units.map((u) => ({ key: u.id, label: u.name }))}
          active={unit.id}
          href={(id) => whatsappUnitHref(units, id)}
          label="Unidade"
        />
      )}

      {evolutionEnabled && !evolutionConfigured && (
        <Alert tone="warn" title="Conexão indisponível neste ambiente">
          A conexão por QR code ainda não foi configurada neste ambiente. Fale com o suporte.
        </Alert>
      )}

      {evolutionEnabled && evolutionConfigured && (
        <Card id="whatsapp-qr" aria-label={`Número por QR code${unitSuffix}`} className="scroll-mt-6 p-5 md:p-8">
          {/* key={status}: quando desconecta, o componente remonta no estado
              novo (o status é estado local dele e não se atualizaria sozinho). */}
          <WhatsappConnect
            unitId={unitId}
            key={evolutionStatus}
            layout="channel"
            initialStatus={evolutionStatus}
            configured={evolutionConfigured}
            autoStart={autoStartQr}
            inboundLast7={data.inboundLast7}
            phone={evolutionRow?.qrPhone ?? null}
            connectedSince={evolutionConnected && evolutionRow?.updatedAt ? dateLabel(evolutionRow.updatedAt) : undefined}
          />
        </Card>
      )}

      {evolutionEnabled && evolutionConnected && (
        <Card className="space-y-3 p-5">
          <h2 className="font-display text-base font-semibold text-white">Atender por mais de um número</h2>
          <p className="text-sm text-white/75">
            Cada unidade tem o seu número por QR code, e a API oficial da Meta é um segundo número na mesma unidade.
            O mesmo agente responde por todos, e a conversa sai pelo número em que o cliente escreveu.
          </p>
          <div className="flex flex-wrap gap-2">
            {data.metaEnabled && <ButtonLink href="/integracoes/whatsapp-oficial" variant="outline" size="sm">Conectar a API oficial</ButtonLink>}
            <ButtonLink href="/configuracoes/unidades" variant="outline" size="sm">Ver unidades</ButtonLink>
          </div>
        </Card>
      )}

      {!evolutionEnabled && evolutionDisabledNotice && (
        // Sem WhatsappConnect de propósito: nada de QR nem de botão de conectar.
        <Alert title="Desativado pelo administrador">
          O agente não recebe nem envia mensagens por este número enquanto isso. Para reativar, fale com o suporte.
        </Alert>
      )}

      {actualSession.user.role === "SUPERADMIN" && evolutionEnabled && evolutionRow?.externalId && (
        // Ferramenta do suporte: fica por último, para não empurrar o QR.
        <section aria-labelledby="ferramentas-suporte" className="space-y-3">
          <h2 id="ferramentas-suporte" className="font-display text-base font-semibold text-white">Ferramentas de suporte</h2>
          <WhatsappHistoryRecovery initial={await readHistoryRecovery(tenantId)} />
        </section>
      )}
    </IntegrationShell>
  );
}
