import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import type { WhatsappHealth } from "./health";

/**
 * Registro das quedas do WhatsApp, para o relatório mensal dizer quanto do mês
 * o agente ficou no ar. O monitor de saúde já sabia que a conexão caiu; só não
 * guardava quando caiu e quando voltou.
 *
 * Só queda **comprovada** vira incidente: o provedor respondeu e disse que a
 * conexão não está aberta (ou que a instância sumiu), e o banco achava que
 * estava conectada. "Silencioso" é suspeita, não prova, e "indeterminado" é
 * problema nosso para perguntar — nenhum dos dois abre nem fecha nada.
 *
 * O início é o momento em que o monitor viu a queda: a queda real pode ter
 * começado até um ciclo antes. Nada aqui lança: é registro, e um registro que
 * derruba o monitor deixa a conta sem alerta.
 */
export async function trackWhatsappIncident(health: WhatsappHealth, now = new Date()): Promise<void> {
  const { tenantId, provider, instanceId } = health;
  try {
    // A primeira varredura marca desde quando há medição; antes disso o
    // relatório diz "não medido".
    await prisma.tenant.updateMany({ where: { id: tenantId, uptimeTrackedSince: null }, data: { uptimeTrackedSince: now } });
    if (!health.reachable) {
      // Não deu para perguntar (`indeterminado`): mantém o que se sabia. Já o
      // "ok" sem consulta é conexão que não se monitora mais (sem instância,
      // Meta desligada no painel): uma queda aberta dela termina aqui.
      if (health.verdict === "ok") await closeWhatsappIncidents(tenantId, provider, now, instanceId);
      return;
    }
    const down = !health.exists || health.liveStatus !== "connected";
    if (!down) { await closeWhatsappIncidents(tenantId, provider, now, instanceId); return; }
    // Desconectado no painel não é queda nova: é estado conhecido. A queda que
    // o próprio monitor abriu segue aberta (ele já sincronizou o status).
    if (health.storedStatus !== "connected") return;
    const kind = health.cause === "banido" || health.cause === "logout" ? health.cause : health.exists ? "desconectado" : "sumiu";
    const data = { tenantId, provider, instanceId, kind, qrPhone: health.qrPhone, startedAt: now };
    const where = { tenantId, provider, instanceId, endedAt: null };
    if (provider === "evolution" && instanceId) {
      await prisma.$transaction(async (tx) => {
        // Só uma varredura pode ganhar a transição. Desconexão voluntária também a invalida.
        const changed = await tx.whatsappInstance.updateMany({
          where: { id: instanceId, tenantId, provider, status: "connected", tenant: { status: "active", evolutionWhatsappEnabled: true } },
          data: { status: health.liveStatus ?? "disconnected", qrPhone: health.qrPhone },
        });
        if (!changed.count) return;
        const open = await tx.whatsappIncident.findFirst({ where, select: { id: true } });
        if (!open) await tx.whatsappIncident.create({ data });
      });
    } else {
      const open = await prisma.whatsappIncident.findFirst({ where, select: { id: true } });
      if (!open) await prisma.whatsappIncident.create({ data });
    }
  } catch {
    logProtectedFailure("[whatsapp incidents] falha ao registrar incidente");
  }
}

/**
 * Fecha as quedas abertas de uma conexão. Também chamada quando a pessoa
 * desconecta pelo painel: dali em diante o número está fora por decisão dela,
 * não por falha, e a queda não pode seguir contando contra o agente.
 */
export async function closeWhatsappIncidents(tenantId: string, provider: string, now = new Date(), instanceId?: string): Promise<void> {
  try {
    await prisma.whatsappIncident.updateMany({
      where: { tenantId, provider, endedAt: null, ...(instanceId && { OR: [{ instanceId }, { instanceId: null }] }) },
      data: { endedAt: now },
    });
  } catch {
    logProtectedFailure("[whatsapp incidents] falha ao fechar incidente");
  }
}
