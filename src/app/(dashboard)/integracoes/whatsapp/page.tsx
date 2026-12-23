import type { Metadata } from "next";
import { requireSession, requirePagePermission } from "@/lib/session";
import { dateLabel, phoneLabel } from "@/lib/format";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { readHistoryRecovery } from "@/modules/inbound/history-recovery";
import { loadWhatsappPageData } from "@/modules/integrations/whatsapp-page-data";
import { Alert } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { WhatsappConnect } from "../WhatsappConnect";
import { NUMBER_ROW_GRID } from "../number-row-grid";
import { AddWhatsappNumber } from "../AddWhatsappNumber";
import { WhatsappNumberLabel } from "../WhatsappNumberLabel";
import { NumberRules } from "../WhatsappControls";
import { WhatsappHistoryRecovery } from "../WhatsappHistoryRecovery";
import { IntegrationShell } from "../_components/IntegrationShell";
import { showUnitSwitcher, whatsappUnitHref } from "../_lib/unit";

export const metadata: Metadata = { title: "WhatsApp por QR code · Integrações" };

/** WhatsApp por QR code (não oficial). A API oficial da Meta tem página própria. */
export default async function WhatsappQrPage({ searchParams }: { searchParams: Promise<{ unidade?: string }> }) {
  const { tenantId, member } = await requirePagePermission("integracoes:gerenciar");
  const actualSession = await requireSession();
  const { unidade } = await searchParams;
  const data = await loadWhatsappPageData(tenantId, unidade);
  const { units, unit, unitId, evolutionRow, evolutionRows, evolutionEnabled } = data;

  // QR desligado pelo admin: a linha segue `connected` no banco (a sessão do
  // aparelho não é derrubada), mas para a conta o número está fora. Falha
  // fechado — sem status conectado, sem QR e sem "Conectar". O cartão só
  // aparece, com o aviso, para quem já usou o QR; quem nunca conectou não vê nada.
  const evolutionDisabledNotice = !evolutionEnabled && Boolean(evolutionRow?.externalId);
  const evolutionConfigured = getWhatsAppProvider("evolution").isConfigured();
  const numbers = evolutionRows;
  const connectedRows = numbers.filter((n) => n.status === "connected");
  const pendingRows = numbers.length ? numbers.filter((n) => n.status !== "connected") : [null];
  const isSuperadmin = actualSession.user.role === "SUPERADMIN";
  const evolutionStatus = !evolutionEnabled
    ? "disconnected"
    : numbers.some((n) => n.status === "connected")
      ? "connected"
      : (numbers[0]?.status ?? "disconnected");
  const evolutionConnected = evolutionStatus === "connected";
  // Gerar o QR sozinho ao abrir a tela só vale para quem usa (ou pode usar) o QR.
  const autoStartQr = evolutionEnabled && (!data.metaEnabled || Boolean(evolutionRow?.externalId));
  const unitSuffix = showUnitSwitcher(units) && unit ? ` · ${unit.name}` : "";

  const renderNumber = (row: (typeof numbers)[number] | null) => {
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
          cancellable={numbers.length > 1}
          heading={
            <WhatsappNumberLabel
              unitId={unitId}
              slot={slot}
              initial={row?.label ?? null}
              placeholder="Dar um nome"
            />
          }
          initialStatus={status}
          configured={evolutionConfigured}
          autoStart={autoStartQr}
          phone={row?.qrPhone ?? null}
          agentReplies={row?.agentReplies !== false}
          connectedSince={connected && row?.updatedAt ? dateLabel(row.updatedAt) : undefined}
        />
      </li>
    );
  };

  return (
    <IntegrationShell
      tenantId={tenantId}
      impersonating={member.impersonating}
      guide="whatsapp"
      connected={evolutionConnected}
      hideAbout
      hideDetails={evolutionConnected}
      aside={evolutionEnabled && connectedRows.length > 0 ? (
        <Card className="p-5">
          <NumberRules
            unitId={unitId}
            numbers={connectedRows.map((n) => ({
              slot: n.slot,
              name: n.label || (n.qrPhone ? phoneLabel(n.qrPhone) : `Número ${n.slot + 1}`),
              // Vazio herda a regra da conta.
              ignoreGroups: n.ignoreGroups ?? data.ignoreGroups,
            }))}
            as="h2"
          />
        </Card>
      ) : undefined}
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
            </h2>
            {evolutionConnected && <AddWhatsappNumber unitId={unitId} />}
          </div>
          {/* Número que ainda precisa ler o código fica ACIMA da tabela; os conectados, na tabela. */}
          {pendingRows.length > 0 && (
            <ul className="divide-y divide-white/20 border-t border-white/10">
              {pendingRows.map(renderNumber)}
            </ul>
          )}
          {connectedRows.length > 0 && (
            <>
              <div
                aria-hidden
                className={`${NUMBER_ROW_GRID} max-md:hidden gap-x-4 border-t border-white/10 px-5 py-2 text-xs font-medium uppercase tracking-wide text-white/50`}
              >
                <span className="text-center">Telefone</span>
                <span className="text-center">Conectado desde</span>
                <span className="text-center">Status</span>
                <span className="text-center">Ações</span>
              </div>
              <ul className="divide-y divide-white/20 border-t border-white/10">
                {connectedRows.map(renderNumber)}
              </ul>
            </>
          )}
          {isSuperadmin && evolutionRow?.externalId && (
            // Ferramenta do suporte: discreta, no rodapé do cartão.
            <details className="border-t border-white/10 px-5 py-3 text-sm">
              <summary className="cursor-pointer text-white/60">Ferramentas de suporte</summary>
              <div className="mt-3">
                <WhatsappHistoryRecovery initial={await readHistoryRecovery(tenantId)} />
              </div>
            </details>
          )}
        </Card>
      )}

      {!evolutionEnabled && evolutionDisabledNotice && (
        // Sem WhatsappConnect de propósito: nada de QR nem de botão de conectar.
        <Alert title="Desativado pelo administrador">
          O agente não recebe nem envia mensagens por este número enquanto isso. Para reativar, fale com o suporte.
        </Alert>
      )}

    </IntegrationShell>
  );
}
