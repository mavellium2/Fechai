import { prisma } from "@/lib/prisma";
import { dateTimeLabel } from "@/lib/format";

export async function clinicorpImportStatus(tenantId: string, now = new Date()) {
  const integration = await prisma.clinicorpIntegration.findUnique({
    where: { tenantId },
    select: { patientsFullAt: true, historyBefore: true, historyBirthMonth: true, historyDoneAt: true, historyRetryAt: true },
  });
  if (!integration) return null;
  const realLead = { tenantId, isTest: false };
  const [patients, records] = await Promise.all([
    prisma.patient.groupBy({
      by: ["externalProvider"], where: { tenantId, externalProvider: "clinicorp", lead: realLead },
      _count: { _all: true, detailsAt: true },
    }),
    prisma.clinicorpRecord.groupBy({
      by: ["kind"], where: { tenantId, lead: realLead }, _count: { _all: true },
    }),
  ]);
  const count = patients[0]?._count;
  const total = count?._all ?? 0;
  const pending = total - (count?.detailsAt ?? 0);
  const { patientsFullAt, historyBefore, historyBirthMonth, historyDoneAt, historyRetryAt } = integration;
  const complete = !!historyDoneAt && !pending;
  const stage = !patientsFullAt ? "Aguardando a primeira leitura da agenda e dos orçamentos."
    : historyBirthMonth < 12 ? `Cadastros por mês de aniversário · ${historyBirthMonth} de 12 meses lidos.`
    : !historyDoneAt ? "Lendo consultas e orçamentos em períodos de 30 dias."
    : pending ? `Completando cadastros · ${pending} pendentes.` : "Leitura do histórico concluída.";
  return {
    total, complete, stage,
    visits: records.find(r => r.kind === "consulta")?._count._all ?? 0,
    estimates: records.find(r => r.kind === "orcamento")?._count._all ?? 0,
    since: historyBefore && historyBefore <= now.toISOString().slice(0, 10)
      ? historyBefore.split("-").reverse().join("/") : null,
    retry: !complete && historyRetryAt && historyRetryAt > now ? dateTimeLabel(historyRetryAt) : null,
  };
}

export type ClinicorpImportStatus = Awaited<ReturnType<typeof clinicorpImportStatus>>;
