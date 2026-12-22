import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { dateLabel } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { requirePagePermission } from "@/lib/session";
import { erasureReviewer } from "@/modules/contacts/privacy-erasure-request";
import { DeliveryForm } from "./DeliveryForm";

export default async function ErasureDeliveriesPage({ searchParams }: { searchParams: Promise<{ protocolo?: string }> }) {
  const { tenantId, member } = await requirePagePermission("pacientes:lgpd");
  if (!await erasureReviewer(prisma, tenantId, member)) notFound();
  const { protocolo } = await searchParams;
  const receipt = typeof protocolo === "string" && protocolo.length === 36 && await prisma.auditLog.findFirst({
    where: { tenantId, event: "privacy.contact_erased", targetType: "ContactErasureRequest", targetId: protocolo },
    select: { targetId: true },
  });
  const rows = await prisma.contactErasureDelivery.findMany({
    where: { tenantId }, orderBy: { createdAt: "asc" },
    select: { protocol: true, pending: true, manual: true, createdAt: true },
  });
  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      <PageHeader eyebrow="Contatos" title="Eliminações" actions={
        <ButtonLink variant="outline" href="/contatos">Voltar aos contatos</ButtonLink>
      } />
      {receipt && (
        <p role="status" className="break-words text-sm text-white/85">Dados locais eliminados. Protocolo {receipt.targetId}.</p>
      )}
      {!rows.length && <p className="text-sm text-white/75">Nenhuma remoção externa pendente.</p>}
      {rows.map((row) => (
        <Card key={row.protocol} className="space-y-3 p-5 text-sm text-white/80">
          <h2 className="break-all font-semibold text-white">Protocolo {row.protocol}</h2>
          <p>Eliminação local em {dateLabel(row.createdAt)}</p>
          {row.pending.length > 0 && <p>Remoção a repetir em {row.pending.join(", ")}.</p>}
          {row.manual.length > 0 && <p>Confira manualmente as cópias em {row.manual.join(", ")} e registre o desfecho na clínica.</p>}
          <DeliveryForm key={row.pending.length ? "retry" : "manual"} protocol={row.protocol} retry={row.pending.length > 0} />
        </Card>
      ))}
    </div>
  );
}
