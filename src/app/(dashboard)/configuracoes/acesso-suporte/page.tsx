import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { dateTimeLabel } from "@/lib/format";
import { requireProductAccess } from "@/lib/require-product";
import { requirePagePermission } from "@/lib/session";
import { getSupportConversationSettings } from "@/modules/admin/support-conversation-access";
import { PANEL_TICKET } from "@/modules/audit/support-notice";
import { SupportDecisionForm, SupportPolicyForm } from "./ApprovalForms";

export const metadata: Metadata = { title: "Acesso de suporte" };

const statuses: Record<string, { label: string; tone: BadgeProps["tone"] }> = {
  PENDING: { label: "Aguardando decisão", tone: "warn" },
  APPROVED: { label: "Aprovado", tone: "success" },
  DENIED: { label: "Recusado", tone: "neutral" },
  REVOKED: { label: "Revogado", tone: "neutral" },
};

export default async function SupportApprovalsPage() {
  const { tenantId, member } = await requirePagePermission("conta:gerenciar");
  if (member.impersonating || member.actorUserId !== member.userId) notFound();
  await requireProductAccess();
  const { required, requests } = await getSupportConversationSettings(tenantId);

  return (
    <div className="space-y-4">
      <Card className="settings-surface p-5 lg:p-6">
        <CardTitle>Acesso do suporte</CardTitle>
        <SupportPolicyForm required={required} />
      </Card>
      <Card className="settings-surface p-5 lg:p-6">
        <CardTitle>Pedidos para consultar conversas e áudios</CardTitle>
        {requests.length ? (
          <ul className="divide-y divide-ink/10 panel:divide-white/10">
            {requests.map((request) => {
              const status = statuses[request.status];
              const canDecide = required && (request.status === "PENDING" || request.status === "APPROVED");
              return (
                <li key={request.id} className="grid gap-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="break-all text-sm font-medium text-ink panel:text-white">{request.ticket === PANEL_TICKET ? "Pedido do Suporte Mavellium" : `Chamado ${request.ticket}`}</h3>
                    <Badge tone={status?.tone}>{status?.label ?? "Indisponível"}</Badge>
                  </div>
                  <p className="break-words text-sm text-ink panel:text-white/80">{request.reason}</p>
                  <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-neutral panel:text-white/60">
                    <div>
                      <dt className="inline font-medium">Pedido em</dt>{" "}
                      <dd className="inline"><time dateTime={request.requestedAt.toISOString()}>{dateTimeLabel(request.requestedAt)}</time></dd>
                    </div>
                    <div>
                      <dt className="inline font-medium">Prazo</dt>{" "}
                      <dd className="inline"><time dateTime={request.expiresAt.toISOString()}>{dateTimeLabel(request.expiresAt)}</time></dd>
                    </div>
                  </dl>
                  {canDecide && <SupportDecisionForm requestId={request.id} ticket={request.ticket} approved={request.status === "APPROVED"} />}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={ShieldCheck}
            title="Nenhum pedido de acesso vigente"
            description="Quando o suporte solicitar a consulta de conversas, o pedido aparecerá aqui."
          />
        )}
      </Card>
    </div>
  );
}
