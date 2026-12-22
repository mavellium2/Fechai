import { prisma } from "@/lib/prisma";
import { isSecretField, REDACTED } from "@/modules/audit/redact";
import { getClinicorpStatus } from "@/modules/scheduling/clinicorp";
import { manualBlockFilter } from "@/modules/whatsapp/contact-suppression";

const PAGE_SIZE = 500;
const CONVERSATION_SOURCES = new Set(["conversations", "messages", "conversationAssignments", "handoffNotices"]);

/** Mesma proteção da auditoria, sem cortar textos, listas ou configurações. */
export function exportJson(value: unknown): string {
  return JSON.stringify(value, (key, item) => {
    if (isSecretField(key)) return REDACTED;
    return typeof item === "bigint" ? item.toString() : item;
  });
}

type Row = { id: string };
type Source = { name: string; read: (cursor?: string) => Promise<Row[]> };
const page = (cursor?: string) => ({
  take: PAGE_SIZE,
  orderBy: { id: "asc" as const },
  ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
});

/** Só chamar após autenticar SUPERADMIN. Todas as coleções são limitadas ao tenant. */
export async function prepareTenantExport(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, omit: { crmActivationToken: true } });
  if (!tenant) return null;
  const includeConversations = tenant.supportConversationApprovalRequired === false;

  const sources: Source[] = [
    { name: "users", read: (cursor) => prisma.user.findMany({
      where: { tenantId },
      omit: {
        passwordHash: true,
        totpSecretCiphertext: true,
        totpLastStep: true,
        totpRecoveryHashes: true,
        totpGoogleChallengeId: true,
      },
      include: { affiliate: true },
      ...page(cursor),
    }) },
    { name: "agents", read: (cursor) => prisma.agent.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "actions", read: (cursor) => prisma.tenantAction.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "knowledgeDocuments", read: (cursor) => prisma.knowledgeDocument.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "knowledgeChunks", read: (cursor) => prisma.knowledgeChunk.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "leads", read: (cursor) => prisma.lead.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "pipelines", read: (cursor) => prisma.pipeline.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "pipelineStages", read: (cursor) => prisma.pipelineStage.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "leadTransitions", read: (cursor) => prisma.leadTransition.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "tags", read: (cursor) => prisma.tag.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "leadTags", read: (cursor) => prisma.leadTag.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "leadTasks", read: (cursor) => prisma.leadTask.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "clinicorpRecords", read: (cursor) => prisma.clinicorpRecord.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "patients", read: (cursor) => prisma.patient.findMany({ where: { tenantId }, omit: { cpf: true }, ...page(cursor) }) },
    { name: "opportunities", read: (cursor) => prisma.opportunity.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "contactLinks", read: (cursor) => prisma.contactLink.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "leadNotes", read: (cursor) => prisma.leadNote.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "conversations", read: (cursor) => prisma.conversation.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "conversationAssignments", read: (cursor) => prisma.conversationAssignment.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "handoffNotices", read: (cursor) => prisma.handoffNotice.findMany({ where: { tenantId }, ...page(cursor) }) },
    // O hash do código de confirmação não sai: é credencial de uso único.
    { name: "teamMemberWhatsapps", read: (cursor) => prisma.teamMemberWhatsapp.findMany({ where: { tenantId }, omit: { codeHash: true }, ...page(cursor) }) },
    { name: "messages", read: async (cursor) => {
      const messages = await prisma.message.findMany({ where: { conversation: { tenantId } }, ...page(cursor) });
      return messages.map(({ audioUrl, ...message }) => ({ ...message, hasAudio: Boolean(audioUrl) }));
    } },
    { name: "appointments", read: (cursor) => prisma.appointment.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "blockedNumbers", read: (cursor) => prisma.whatsappBlockedNumber.findMany({ where: { tenantId, ...manualBlockFilter }, ...page(cursor) }) },
    { name: "feedbacks", read: (cursor) => prisma.feedback.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "leadValues", read: (cursor) => prisma.tenantLeadValue.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "attendanceCosts", read: (cursor) => prisma.tenantAttendanceCost.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "referrals", read: (cursor) => prisma.referral.findMany({ where: { tenantId }, include: { commissions: true }, ...page(cursor) }) },
    { name: "profile", read: (cursor) => prisma.tenantProfile.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "profileHistory", read: (cursor) => prisma.tenantProfileHistory.findMany({ where: { tenantId }, ...page(cursor) }) },
    // As funções são do sistema todo; saem só os nomes das que as pessoas desta conta têm.
    { name: "clientPeople", read: async (cursor) => {
      const people = await prisma.clientPerson.findMany({ where: { tenantId }, ...page(cursor) });
      const ids = [...new Set(people.flatMap((person) => person.jobRoleIds ?? []))];
      const roles = ids.length ? await prisma.jobRole.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
      return people.map((person) => ({ ...person, jobRoles: roles.filter((role) => person.jobRoleIds?.includes(role.id)).map((role) => role.name) }));
    } },
    { name: "suppliers", read: (cursor) => prisma.clientSupplier.findMany({ where: { tenantId }, include: { company: { select: { name: true } } }, ...page(cursor) }) },
    { name: "prices", read: (cursor) => prisma.tenantPrice.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "clientEvents", read: (cursor) => prisma.clientEvent.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "clientMedia", read: (cursor) => prisma.clientMedia.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "usageHits", read: (cursor) => prisma.usageHit.findMany({ where: { tenantId }, ...page(cursor) }) },
    { name: "auditLogs", read: (cursor) => prisma.auditLog.findMany({
      where: { tenantId },
      ...page(cursor),
      omit: { integritySequence: true, integrityHash: true, integrityPrevHash: true, integrityTenantHash: true },
    }) },
  ];

  async function* chunks() {
    const [whatsapp, calendar, calendarFeatures, clinicorp] = await Promise.all([
      // Uma linha por conexão (QR e API oficial); `integrations.whatsapp` é uma lista desde a versão 2.
      prisma.whatsappInstance.findMany({ where: { tenantId }, orderBy: { provider: "asc" }, omit: { metaAccessTokenEncrypted: true, metaAppSecretEncrypted: true, metaVerifyTokenEncrypted: true } }),
      prisma.calendarIntegration.findUnique({ where: { tenantId }, omit: { accessToken: true, refreshToken: true } }),
      prisma.calendarFeatures.findUnique({ where: { tenantId } }),
      getClinicorpStatus(tenantId),
    ]);
    yield "{\n\"metadata\":" + exportJson({
      format: "fechai-tenant-export", version: 2, exportedAt: new Date().toISOString(),
      tenantId, timezoneForDates: "UTC (ISO 8601); fusos de atendimento estão nas configurações",
      notes: [
        includeConversations
          ? "Inclui todo o histórico disponível no banco, inclusive testes e registros arquivados, sem limite de quantidade."
          : "Conversas, mensagens, atribuições e transbordos ficam reservados à consulta individual aprovada pela clínica.",
        "Senhas, tokens, chaves, sessões de autenticação e vetores de embeddings não são exportados.",
        "Mensagens com áudio têm o indicador hasAudio. Arquivos da base de conhecimento são referenciados por URL.",
        "Agenda externa e logs do servidor não são consultados. Dados podem mudar durante a leitura.",
        "Dados de outras contas indicadas por afiliados não fazem parte desta exportação.",
      ],
    });
    yield ',\n"tenant":' + exportJson(tenant);
    yield ',\n"integrations":' + exportJson({ whatsapp, calendar, calendarFeatures, clinicorp });
    const counts: Record<string, number> = {};
    for (const source of sources) {
      yield `,\n${JSON.stringify(source.name)}:[`;
      let cursor: string | undefined;
      let count = 0;
      const conversationSource = CONVERSATION_SOURCES.has(source.name);
      while (!conversationSource || includeConversations) {
        if (conversationSource) {
          const allowed = await prisma.tenant.findFirst({
            where: { id: tenantId, supportConversationApprovalRequired: false }, select: { id: true },
          });
          if (!allowed) throw new Error("A política de acesso às conversas mudou durante a exportação.");
        }
        const rows = await source.read(cursor);
        for (const row of rows) {
          yield (count++ ? ",\n" : "\n") + exportJson(row);
        }
        if (rows.length < PAGE_SIZE) break;
        cursor = rows.at(-1)!.id;
      }
      counts[source.name] = count;
      yield "\n]";
    }
    yield ',\n"counts":' + exportJson(counts) + ',\n"completed":true\n}';
  }

  return { tenant, chunks };
}
