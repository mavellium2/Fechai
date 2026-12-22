import { prisma } from "@/lib/prisma";

/**
 * Qual agente atende este turno. Com `agentId` explícito (sandbox de um agente
 * específico), usa aquele — validando que é da conta. Sem ele (webhook do
 * WhatsApp, que hoje tem um número por conta), cai no agente principal; se
 * nenhum estiver marcado, no mais antigo, para a conta nunca ficar muda.
 *
 * O agente DESLIGADO continua sendo resolvido aqui, em vez de filtrado por
 * `enabled: true`: filtrar faria o turno cair no próximo agente da conta e o
 * botão de desligar não desligaria nada. Quem trata o `enabled: false` é
 * `runAgentTurn`.
 *
 * Exportada porque o webhook do WhatsApp também precisa dela: para saber se a
 * opção "ouvir áudio" está ligada antes de gastar uma transcrição, e a de
 * "assumir com reação" antes de o atendente pausar a conversa.
 */
export async function resolveAgent(tenantId: string, agentId?: string) {
  const select = {
    id: true,
    systemPrompt: true,
    noShowConfig: true,
    enabled: true,
    listenAudio: true,
    stopOnEmoji: true,
    // O webhook decide com estes dois se a resposta sai em voz (ver
    // modules/voice/reply.ts) — vêm juntos para não custar uma segunda query
    // por mensagem recebida.
    speakReplies: true,
    voiceId: true,
    // Como a voz se comporta e o que ela não pronuncia (ver modules/voice).
    // Vêm na mesma query pelo mesmo motivo dos dois acima.
    voiceStyle: true,
    voicePrompt: true,
    speechBlocklist: true,
    variableDefinitions: true,
  } as const;
  if (agentId) {
    return prisma.agent.findFirst({
      where: { id: agentId, tenantId, archived: false },
      select,
    });
  }
  return prisma.agent.findFirst({
    where: { tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select,
  });
}

export type ResolvedAgent = NonNullable<Awaited<ReturnType<typeof resolveAgent>>>;
