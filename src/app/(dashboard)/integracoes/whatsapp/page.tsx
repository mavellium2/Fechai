import type { Metadata } from "next";
import { requireSession, requirePagePermission } from "@/lib/session";
import { dateLabel } from "@/lib/format";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { readHistoryRecovery } from "@/modules/inbound/history-recovery";
import { loadWhatsappPageData } from "@/modules/integrations/whatsapp-page-data";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { NUMBER_ROW_GRID, WhatsappConnect } from "../WhatsappConnect";
import { AddWhatsappNumber } from "../AddWhatsappNumber";
import { WhatsappNumberLabel } from "../WhatsappNumberLabel";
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
  const { units, unit, unitId, evolutionRow, evolutionRows, evolutionEnabled, agentName, agentEnabled } = data;

  // QR desligado pelo admin: a linha segue `connected` no banco (a sessão do
  // aparelho não é derrubada), mas para a conta o número está fora. Falha
  // fechado — sem status conectado, sem QR e sem "Conectar". O cartão só
  // aparece, com o aviso, para quem já usou o QR; quem nunca conectou não vê nada.
  const evolutionDisabledNotice = !evolutionEnabled && Boolean(evolutionRow?.externalId);
  const evolutionConfigured = getWhatsAppProvider("evolution").isConfigured();
  const numbers = evolutionRows;
  const evolutionStatus = !evolutionEnabled
    ? "disconnected"
    : numbers.some((n) => n.status === "connected")
      ? "connected"
      : (numbers[0]?.status ?? "disconnected");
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
        <Card id="whatsapp-qr" aria-label={`Números por QR code${unitSuffix}`} className="scroll-mt-6 p-0">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3">
            <h2 className="font-display text-base font-semibold text-white">
              {numbers.length > 1 ? `${numbers.length} números` : "Número"} por QR code
              <span className="ml-3 text-sm font-normal text-white/60">
                <span className="font-mono tabular-nums text-white/80">{data.inboundLast7}</span> msgs em 7 dias
              </span>
            </h2>
            {evolutionConnected && <AddWhatsappNumber unitId={unitId} />}
          </div>
          <div
            aria-hidden
            className={`${NUMBER_ROW_GRID} max-md:hidden gap-x-4 border-t border-white/10 px-5 py-2 text-xs font-medium uppercase tracking-wide text-white/50`}
          >
            <span>Telefone</span>
            <span>Conectado desde</span>
            <span>Status</span>
            <span className="text-right">Ações</span>
          </div>
          <ul className="divide-y divide-white/10 border-t border-white/10">
            {(numbers.length ? numbers : [null]).map((row) => {
              const slot = row?.slot ?? 0;
              const status = row?.status ?? "disconnected";
              const connected = status === "connected";
              return (
                <li key={slot} className="px-5 py-3">
                  {/* key: quando o status muda, o componente remonta no estado novo
                      (o status é estado local dele e não se atualizaria sozinho). */}
                  <WhatsappConnect
                    unitId={unitId}
                    slot={slot}
                    key={`${slot}-${status}`}
                    layout="channel"
                    compact
                    heading={
                      <WhatsappNumberLabel
                        unitId={unitId}
                        slot={slot}
                        initial={row?.label ?? null}
                        placeholder={slot === 0 ? "Número principal" : `Número ${slot + 1}`}
                      />
                    }
                    initialStatus={status}
                    configured={evolutionConfigured}
                    autoStart={autoStartQr}
                    phone={row?.qrPhone ?? null}
                    connectedSince={connected && row?.updatedAt ? dateLabel(row.updatedAt) : undefined}
                  />
                </li>
              );
            })}
          </ul>
          {evolutionConnected && data.metaEnabled && (
            <p className="border-t border-white/10 px-5 py-3 text-sm text-white/70">
              Quer um número da API oficial da Meta também?{" "}
              <a href="/integracoes/whatsapp-oficial" className="text-white underline underline-offset-2">Conectar a API oficial</a>
            </p>
          )}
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
