import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { isEncryptionConfigured } from "@/lib/crypto";
import { dateLabel } from "@/lib/format";
import { metaWebhookUrl, readMetaWebhookSecrets } from "@/modules/whatsapp/meta-config";
import { embeddedSignupPublicConfig } from "@/modules/whatsapp/embedded-signup-config";
import { buildWhatsappSummary } from "@/modules/integrations/whatsapp-summary";
import { loadWhatsappPageData } from "@/modules/integrations/whatsapp-page-data";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { MetaWhatsappConnect } from "../MetaWhatsappConnect";
import { AttendanceControls } from "../WhatsappControls";
import { WhatsappSummary } from "../WhatsappSummary";
import { IntegrationShell } from "../_components/IntegrationShell";
import { metaUnitHref, showUnitSwitcher } from "../_lib/unit";

export const metadata: Metadata = { title: "WhatsApp API oficial · Integrações" };

const STATUS_LABEL: Record<string, { label: string; tone: "success" | "warn" | "neutral" }> = {
  disconnected: { label: "Não conectado", tone: "neutral" },
  connected: { label: "Conectado", tone: "success" },
};

/** WhatsApp pela API oficial da Meta. O QR code tem página própria. */
export default async function WhatsappOficialPage({ searchParams }: { searchParams: Promise<{ unidade?: string }> }) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const { unidade } = await searchParams;
  const data = await loadWhatsappPageData(tenantId, unidade);
  const { units, unit, unitId, metaEnabled, metaRow, agentName, agentEnabled } = data;

  const metaStatus = metaRow?.status ?? "disconnected";
  const metaConnected = metaStatus === "connected";
  const metaLabel = STATUS_LABEL[metaStatus] ?? { label: metaStatus, tone: "neutral" as const };
  const metaSecrets = metaRow ? readMetaWebhookSecrets(metaRow) : null;
  const unitSuffix = showUnitSwitcher(units) && unit ? ` · ${unit.name}` : "";
  // O resumo desta tela fala só da API oficial.
  const summary = buildWhatsappSummary({
    evolutionEnabled: false, metaEnabled, evolutionRow: null, metaRow,
    inboundLast7: data.inboundLast7, agentEnabled,
  });

  return (
    <IntegrationShell tenantId={tenantId} impersonating={member.impersonating} guide="whatsapp-oficial">
      {!metaEnabled ? (
        // Falha fechada: sem a liberação do administrador, nada da Meta é exposto.
        <Alert title="Ainda não liberada na sua conta">
          A API oficial da Meta ainda não foi liberada para a sua conta. Fale com o suporte para ativar.
        </Alert>
      ) : (
        <>
          {showUnitSwitcher(units) && unit && (
            <FilterTabs
              options={units.map((u) => ({ key: u.id, label: u.name }))}
              active={unit.id}
              href={(id) => metaUnitHref(units, id)}
              label="Unidade"
            />
          )}

          <WhatsappSummary summary={summary} agentName={agentName} agentEnabled={agentEnabled} />

          <Card id="whatsapp-meta" className={`scroll-mt-6 ${metaConnected ? "p-5 md:p-6" : "border-white/20 md:p-8"}`}>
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

          <section aria-labelledby="whatsapp-regras" className="space-y-3">
            <h2 id="whatsapp-regras" className="font-display text-lg font-semibold text-white">Regras da conta</h2>
            <Card className="space-y-6 md:p-8">
              <AttendanceControls
                agentName={agentName}
                agentEnabled={agentEnabled}
                ignoreGroups={data.ignoreGroups}
                allNumbers
                as="h3"
              />
            </Card>
          </section>
        </>
      )}
    </IntegrationShell>
  );
}
