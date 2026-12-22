import { sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";

export function qrIncidentLabel(kind: string) {
  if (kind === "banido") return "Possível banimento · confirmar no aparelho";
  if (kind === "logout") return "Sessão encerrada · conferir aparelhos conectados";
  if (kind === "sumiu") return "Instância ausente na Evolution";
  return "Desconexão sem motivo identificado";
}

async function postChannel(url: string | undefined, text: string) {
  if (!url?.startsWith("https://")) return false;
  try {
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    await response.body?.cancel().catch(() => {});
    return response.ok;
  } catch {
    return false;
  }
}

/** Cada destino confirma a própria entrega. Uma reserva abandonada expira no próximo ciclo. */
export async function notifyQrIncident(tenantId: string, instanceId: string, name: string, now: Date) {
  const where = { tenantId, instanceId, provider: "evolution", endedAt: null, acknowledgedAt: null,
    tenant: { status: "active", evolutionWhatsappEnabled: true } };
  const incident = await prisma.whatsappIncident.findFirst({ where });
  if (!incident) return;
  const escalate = +now - +incident.startedAt >= 30 * 60_000;
  const channel = escalate ? "channelEscalatedAt" : "channelAlertAt";
  const email = escalate ? "emailEscalatedAt" : "emailAlertAt";
  if (incident[channel] && incident[email]) return;

  const id = incident.id;
  const claim = await prisma.whatsappIncident.updateMany({
    where: {
      ...where, id, [channel]: incident[channel], [email]: incident[email],
      OR: [{ alertClaimedAt: null }, { alertClaimedAt: { lte: new Date(+now - 60_000) } }],
    },
    data: { alertClaimedAt: now },
  });
  if (!claim.count) return;

  const subject = escalate ? "WhatsApp QR · 30 min sem reconhecimento" : "WhatsApp QR · queda detectada";
  const account = name.replace(/[\r\n<>@]/g, " ").slice(0, 120);
  const url = (process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "") + "/admin/clientes#qr-" + id;
  const text = [
    subject, account + " (" + tenantId + ")", incident.qrPhone ? "+" + incident.qrPhone : "Número indisponível · linha " + instanceId,
    qrIncidentLabel(incident.kind), "Início " + incident.startedAt.toISOString(), "Assumir em " + url,
  ].join("\n");
  const webhook = process.env.WHATSAPP_OPS_WEBHOOK;
  const to = escalate ? process.env.WHATSAPP_OPS_ESCALATION_EMAIL || process.env.WHATSAPP_OPS_EMAIL : process.env.WHATSAPP_OPS_EMAIL;
  const [posted, sent] = await Promise.all([
    incident[channel] ? true : postChannel(escalate ? process.env.WHATSAPP_OPS_ESCALATION_WEBHOOK || webhook : webhook, text),
    incident[email] ? true : to ? sendMail({
      to, subject, text, sensitive: true, html: "<pre>" + text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "</pre>",
    }).then(result => result.ok) : false,
  ]);
  if (!posted || !sent) console.error("[whatsapp ops] verifique os destinos e a entrega do alerta");
  await prisma.whatsappIncident.updateMany({
    where: { tenantId, id, alertClaimedAt: now },
    data: {
      ...(posted && !incident[channel] && { [channel]: now }),
      ...(sent && !incident[email] && { [email]: now }),
      alertClaimedAt: null,
    },
  });
}

export async function acknowledgeQrIncident(tenantId: string, id: string, userId: string) {
  const result = await prisma.whatsappIncident.updateMany({
    where: { tenantId, id, provider: "evolution", endedAt: null, acknowledgedAt: null, instanceId: { not: null } },
    data: { acknowledgedAt: new Date(), acknowledgedBy: userId },
  });
  return result.count === 1;
}
