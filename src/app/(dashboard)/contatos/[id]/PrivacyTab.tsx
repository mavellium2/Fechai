import type { ReactNode } from "react";
import { Card, CardTitle } from "@/components/ui/card";
import { logProtectedFailure } from "@/lib/protected-log";
import { erasureApproval } from "@/modules/contacts/privacy-erasure-delivery";
import { loadContactErasureRequest } from "@/modules/contacts/privacy-erasure-request";
import { loadContactPrivacyImpact } from "@/modules/contacts/privacy-impact";
import { PrivacyErasurePanel } from "./PrivacyErasurePanel";
import { PrivacyExportForm } from "./PrivacyExportForm";
import { PrivacyImpactPanel } from "./PrivacyImpactPanel";

export const EXPORT_ERRORS = ["invalida", "indisponivel", "arquivo-grande"] as const;
export type PrivacyExportError = (typeof EXPORT_ERRORS)[number];

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="settings-surface min-w-0 p-5 lg:p-6">
      <CardTitle>{title}</CardTitle>
      {children}
    </Card>
  );
}

/** Aba Privacidade: exportar, prever e pedir a eliminação dos dados. A página já conferiu a permissão. */
export async function PrivacyTab({ tenantId, member, leadId, base, showImpact, exportError, canReview, canSuppress }: {
  tenantId: string;
  member: Parameters<typeof loadContactPrivacyImpact>[1] & Parameters<typeof loadContactErasureRequest>[1];
  leadId: string;
  base: string;
  showImpact: boolean;
  exportError?: PrivacyExportError;
  canReview: boolean;
  canSuppress: boolean;
}) {
  const [impact, request] = await Promise.all([
    showImpact ? loadContactPrivacyImpact(tenantId, member, leadId).catch(() => {
      logProtectedFailure("[contatos] não foi possível consultar a prévia de eliminação");
      return null;
    }) : undefined,
    loadContactErasureRequest(tenantId, member, leadId).catch(() => {
      logProtectedFailure("[contatos] não foi possível consultar a solicitação de eliminação");
      return undefined;
    }),
  ]);
  return (
    <div className="space-y-4">
      <Block title="Exportar dados do contato">
        <PrivacyExportForm contactId={leadId} error={exportError} />
      </Block>
      <div id="previa-de-eliminacao" className="scroll-mt-4">
        <Block title="Prévia de eliminação">
          <PrivacyImpactPanel base={base} impact={impact} />
        </Block>
      </div>
      <Block title="Solicitação de eliminação">
        <PrivacyErasurePanel key={leadId} leadId={leadId} canReview={canReview}
          executionEnabled={canReview && Boolean(erasureApproval(tenantId))}
          canSuppress={canSuppress} hasPreview={Boolean(impact)} request={request && {
            ...request, requestedAt: request.requestedAt.toISOString(),
            reviewedAt: request.reviewedAt?.toISOString() ?? null,
            reviewReference: canReview ? request.reviewReference : null,
          }} />
      </Block>
    </div>
  );
}
