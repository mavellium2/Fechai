import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { stopImpersonation } from "@/app/(admin)/security-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { dateTimeLabel } from "@/lib/format";
import { getSupportAccess } from "@/lib/impersonation";
import { prisma } from "@/lib/prisma";
import { requireSuperadmin } from "@/lib/session";
import { currentSupportAccess } from "@/modules/admin/support-access";
import { getSupportConversationAccess } from "@/modules/admin/support-conversation-access";
import { supportWriteGrant } from "@/modules/admin/support-write";
import { SupportConversationTools, SupportWriteTools } from "./SupportAccessTools";

export const metadata: Metadata = { title: "Acesso de suporte" };

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ encerramento?: string }> }) {
  const { user } = await requireSuperadmin({ allowSupport: true });
  const [access, { encerramento }] = await Promise.all([currentSupportAccess(user.id), searchParams]);
  const tenant = access && await prisma.tenant.findFirst({
    where: { id: access.tenantId, status: "active" }, select: { name: true, planKey: true },
  });
  const endForm = (
    <form action={stopImpersonation}>
      <Button type="submit" variant="outline" size="sm">Encerrar acesso</Button>
    </form>
  );
  const endWarning = encerramento === "pendente" && (
    <Alert tone="danger">O encerramento ainda não foi registrado. Tente encerrar o acesso novamente.</Alert>
  );
  if (!access || !tenant) {
    if (!(await getSupportAccess(user.id))) redirect("/admin/clientes");
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        {endWarning}
        <Alert title="Consulta indisponível">Encerre o acesso atual para abrir outra consulta.</Alert>
        {endForm}
      </div>
    );
  }

  const { tenantId } = access;
  const [units, team, connectedNumbers, conversationAccess, writeGrant] = await Promise.all([
    prisma.unit.count({ where: { tenantId, active: true } }),
    prisma.user.count({ where: { tenantId, active: true, role: "OWNER" } }),
    prisma.whatsappInstance.count({ where: { tenantId, status: "connected" } }),
    getSupportConversationAccess(access),
    supportWriteGrant(access),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {endWarning}
      <Alert title={writeGrant ? "Suporte com edição restrita" : "Suporte em modo somente leitura"}>
        Este acesso vence em {dateTimeLabel(access.expiresAt)}.
      </Alert>
      <Card className="space-y-4 p-5 lg:p-6">
        <CardTitle action={endForm}>{tenant.name}</CardTitle>
        <dl className="grid gap-4 sm:grid-cols-2">
          {[
            ["Chamado", access.ticket],
            ["Plano", tenant.planKey ?? "—"],
            ["Unidades ativas", units],
            ["Pessoas ativas na equipe", team],
            ["Números de WhatsApp conectados", connectedNumbers],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-white/60">{label}</dt>
              <dd className="mt-1 break-words text-sm text-white">{value}</dd>
            </div>
          ))}
          <div className="sm:col-span-2">
            <dt className="text-xs text-white/60">Motivo do acesso</dt>
            <dd className="mt-1 break-words text-sm text-white">{access.reason}</dd>
          </div>
        </dl>
      </Card>
      <SupportConversationTools
        required={conversationAccess.required}
        request={conversationAccess.request && {
          status: conversationAccess.request.status, expiresLabel: dateTimeLabel(conversationAccess.request.expiresAt),
        }}
      />
      <SupportWriteTools granted={Boolean(writeGrant)} clinicName={tenant.name} />
    </div>
  );
}
