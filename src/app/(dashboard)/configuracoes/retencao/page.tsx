import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { dateTimeLabel } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { requireProductAccess } from "@/lib/require-product";
import { requirePagePermission } from "@/lib/session";
import { getRetentionPolicy } from "@/modules/privacy/retention-policy";
import { getRetentionPreview } from "@/modules/privacy/retention-preview";
import { RETENTION_PREVIEW_LABELS, RETENTION_THRESHOLD_FIELDS } from "@/modules/privacy/retention-shape";
import { RetentionDraftForm } from "./RetentionDraftForm";

export const metadata: Metadata = { title: "Retenção de dados" };
const path = "/configuracoes/retencao";

export default async function RetentionPage({ searchParams }: { searchParams: Promise<{ simular?: string }> }) {
  const { tenantId, member } = await requirePagePermission("conta:gerenciar");
  if (member.teamRole !== "OWNER" || member.impersonating || member.actorUserId !== member.userId) notFound();
  await requireProductAccess();
  if (!(await prisma.tenant.findFirst({ where: { id: tenantId, status: "active" }, select: { id: true } }))) notFound();

  const [draft, { simular }] = await Promise.all([getRetentionPolicy(tenantId), searchParams]);
  const ready = draft && RETENTION_THRESHOLD_FIELDS.some((field) => draft[field] !== null);
  const preview = simular === "1" && draft && ready ? await getRetentionPreview(tenantId, draft).catch(() => {
    logProtectedFailure("[retenção] falha na simulação sob demanda");
    return null;
  }) : null;

  return (
    <div className="max-w-3xl space-y-4">
      <Card className="settings-surface space-y-4 p-5 lg:p-6">
        <CardTitle hint="Preencha em dias. Deixe em branco as categorias que deseja tirar da simulação.">Retenção de dados</CardTitle>
        <Alert title="Simulação">
          Salvar os prazos permite simular o impacto. O expurgo exige aprovação específica pela clínica e ativação pela equipe de operação.
          Alterar um prazo suspende a execução da revisão anterior.
        </Alert>
        <RetentionDraftForm draft={draft} />
      </Card>
      {ready && (
        <Card className="settings-surface space-y-4 p-5 lg:p-6">
          <CardTitle action={<ButtonLink href={path + "?simular=1"} prefetch={false} variant="outline" size="sm">Simular agora</ButtonLink>}>
            Registros para revisão
          </CardTitle>
          <p className="text-sm text-neutral">Revisão dos prazos · {draft.revision}</p>
          {draft.lastPreviewAt && <p className="text-sm text-neutral">Última simulação diária registrada em {dateTimeLabel(draft.lastPreviewAt)}.</p>}
          {simular === "1" && !preview && <Alert tone="danger">Não foi possível concluir a simulação. Tente novamente.</Alert>}
          {preview && (
            <>
              <dl className="grid gap-4 sm:grid-cols-2">
                {(Object.keys(RETENTION_PREVIEW_LABELS) as (keyof typeof RETENTION_PREVIEW_LABELS)[]).map((field) => preview[field] !== null && (
                  <div key={field} className="space-y-1">
                    <dt className="text-sm text-neutral">{RETENTION_PREVIEW_LABELS[field]}</dt>
                    <dd className="font-medium">{preview[field]?.toLocaleString("pt-BR")}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm text-neutral">A idade do áudio usa a data da mensagem ou do comentário. Revise os vínculos com relatórios fechados antes de decidir o tratamento dos registros.</p>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
