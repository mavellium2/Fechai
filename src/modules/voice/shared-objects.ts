import type { Prisma } from "@prisma/client";
import { voiceFolder } from "@/lib/voice-path";
import { voiceObjectKey } from "./storage";

/**
 * Inclui vínculos inconsistentes em outra conta somente quando apontam para
 * a pasta do titular em análise. O chamador recebe apenas as chaves validadas.
 */
export async function sharedVoiceObjectKeys(tx: Prisma.TransactionClient, tenantId: string, conversationId: string) {
  const current = voiceFolder(tenantId, conversationId);
  const legacy = `voz/${tenantId}/${conversationId}/`;
  const rows = await tx.$queryRaw<{ reference: string }[]>`
    WITH refs AS (
      SELECT m."audioUrl" AS reference, c."tenantId" FROM "Message" m
      JOIN "Conversation" c ON c.id = m."conversationId"
      WHERE m."conversationId" <> ${conversationId} AND m."audioUrl" IS NOT NULL
      UNION ALL
      SELECT "commentAudioUrl", "tenantId" FROM "SatisfactionSurvey"
      WHERE ("conversationId" <> ${conversationId} OR "tenantId" <> ${tenantId}) AND "commentAudioUrl" IS NOT NULL
    )
    SELECT DISTINCT reference FROM refs
    WHERE strpos(reference, ${current}) > 0 OR strpos(reference, ${legacy}) > 0
      OR ("tenantId" = ${tenantId} AND strpos(reference, '%') > 0)
  `;
  const shared = new Set<string>();
  for (const { reference } of rows) {
    const key = voiceObjectKey({ tenantId, conversationId, reference });
    if (key) shared.add(key);
  }
  return shared;
}
