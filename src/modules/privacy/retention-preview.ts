import { prisma } from "@/lib/prisma";
import { retentionThresholdsSchema, type RetentionThresholds } from "@/modules/audit/retention-shape";

const DAY_MS = 86_400_000;

export type RetentionPreview = {
  conversations: number | null;
  audioReferences: number | null;
  auditEvents: number | null;
  approvedReportVersions: number;
};

/** Conta candidatos pelo tempo. O resultado não identifica o que pode ser removido. */
export async function getRetentionPreview(
  tenantId: string,
  input: RetentionThresholds,
  now = new Date(),
): Promise<RetentionPreview | null> {
  const parsed = retentionThresholdsSchema.safeParse(input);
  if (!tenantId || !parsed.success || !Number.isFinite(+now)) return null;
  const active = { status: "active" } as const;
  if (!(await prisma.tenant.findFirst({ where: { id: tenantId, ...active }, select: { id: true } }))) return null;

  const { conversationDays, audioDays, auditDays } = parsed.data;
  const threshold = (days: number) => new Date(+now - days * DAY_MS);
  const conversationCutoff = conversationDays === null ? null : threshold(conversationDays);
  const audioCutoff = audioDays === null ? null : threshold(audioDays);
  const conversation = { tenantId, isTest: false, tenant: active, lead: { tenantId, isTest: false } };
  const [conversations, messageAudio, surveyAudio, auditEvents, approvedReportVersions] = await Promise.all([
    conversationCutoff ? prisma.conversation.count({
      where: {
        ...conversation, updatedAt: { lt: conversationCutoff },
        OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: conversationCutoff } }],
        messages: { none: { createdAt: { gte: conversationCutoff } } },
      },
    }) : null,
    audioCutoff ? prisma.message.count({
      where: { conversation, audioUrl: { not: null }, createdAt: { lt: audioCutoff } },
    }) : 0,
    audioCutoff ? prisma.satisfactionSurvey.count({
      where: { tenantId, tenant: active, conversation, isTest: false, commentAudioUrl: { not: null }, commentAt: { lt: audioCutoff } },
    }) : 0,
    auditDays === null ? null : prisma.auditLog.count({
      where: { tenantId, tenant: active, createdAt: { lt: threshold(auditDays) } },
    }),
    prisma.monthlyRoiReportVersion.count({ where: { tenantId, report: { tenantId, tenant: active } } }),
  ]);
  return { conversations, audioReferences: audioCutoff ? messageAudio + surveyAudio : null, auditEvents, approvedReportVersions };
}
