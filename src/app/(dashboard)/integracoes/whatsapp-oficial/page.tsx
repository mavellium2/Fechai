import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/session";
import { isEncryptionConfigured } from "@/lib/crypto";
import { dateLabel } from "@/lib/format";
import { metaWebhookUrl, readMetaWebhookSecrets } from "@/modules/whatsapp/meta-config";
import { embeddedSignupPublicConfig } from "@/modules/whatsapp/embedded-signup-config";
import { loadWhatsappPageData } from "@/modules/integrations/whatsapp-page-data";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { MetaWhatsappConnect } from "../MetaWhatsappConnect";
import { AttendanceControls } from "../WhatsappControls";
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

  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      guide="whatsapp-oficial"
      connected={metaConnected}
      aside={metaEnabled ? (
        <Card className="p-5">
          <AttendanceControls
            agentName={agentName}
            agentEnabled={agentEnabled}
            ignoreGroups={data.ignoreGroups}
            showGroups={false}
            allNumbers
            as="h2"
          />
        </Card>
      ) : undefined}
      status={metaEnabled ? <StatusDot tone={metaLabel.tone}>{metaLabel.label}</StatusDot> : undefined}
    >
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

          <Card id="whatsapp-meta" aria-label={`API oficial da Meta${unitSuffix}`} className="scroll-mt-6 p-5 md:p-8">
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

        </>
      )}
    </IntegrationShell>
  );
}
