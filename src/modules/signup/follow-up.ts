import { logProtectedFailure } from "@/lib/protected-log";
import { prisma } from "@/lib/prisma";
import { onlyDigits } from "@/lib/br-lead";
import { systemScope } from "@/lib/tenant-scope";
import { getWhatsAppProvider } from "@/modules/whatsapp";
import { partsInZone } from "@/lib/time";
import { DRAFT_TTL_DAYS, draftToken } from "./draft";

/**
 * Um único lembrete pelo WhatsApp para quem parou no meio do cadastro.
 *
 * Desligado por padrão: só envia com `SIGNUP_FOLLOWUP_TENANT_ID` apontando para
 * a conta da própria plataforma, pelo número dela conectado por QR code (a Meta
 * exige modelo aprovado para mensagem que a empresa inicia).
 */
const WAIT_MS = 60 * 60_000;
const MAX_AGE_MS = 48 * 60 * 60_000;
const OPENS_AT = 9;
const CLOSES_AT = 20;

export function followUpMessage(name: string, link: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return [
    `Oi${first ? `, ${first}` : ""}! Aqui é do fechai.`,
    "Vi que você começou o cadastro e não terminou. Dá para continuar de onde parou:",
    link,
    "Se travou em alguma coisa, é só responder aqui. Se não quiser receber mensagens, é só avisar.",
  ].join("\n\n");
}

export async function scanSignupFollowUps(now = new Date()): Promise<number> {
  await prisma.signupDraft.deleteMany({ where: { updatedAt: { lt: new Date(now.getTime() - DRAFT_TTL_DAYS * 86_400_000) } } });

  const tenantId = process.env.SIGNUP_FOLLOWUP_TENANT_ID?.trim();
  const base = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)?.trim().replace(/\/+$/, "");
  if (!tenantId || !base) return 0;
  const { hour } = partsInZone(now, "America/Sao_Paulo");
  if (hour < OPENS_AT || hour >= CLOSES_AT) return 0;

  const instance = await prisma.whatsappInstance.findFirst({
    where: { tenantId, provider: "evolution", status: "connected", externalId: { not: null } },
    select: { externalId: true },
  });
  if (!instance?.externalId) return 0;

  const drafts = await prisma.signupDraft.findMany({
    where: { followedUpAt: null, updatedAt: { lte: new Date(now.getTime() - WAIT_MS), gte: new Date(now.getTime() - MAX_AGE_MS) } },
    orderBy: { updatedAt: "asc" },
    take: 20,
  });

  let sent = 0;
  for (const draft of drafts) {
    // Marca antes de enviar: dois workers não mandam duas vezes, e falha não repete.
    const claimed = await prisma.signupDraft.updateMany({ where: { id: draft.id, followedUpAt: null }, data: { followedUpAt: now } });
    if (!claimed.count) continue;
    const hasAccount = await systemScope("cadastro: follow-up de quem não criou conta", () =>
      prisma.user.findUnique({ where: { email: draft.email }, select: { id: true } }),
    );
    if (hasAccount) continue;
    try {
      const digits = onlyDigits(draft.phone);
      await getWhatsAppProvider("evolution").sendMessage(instance.externalId, `55${digits}`, followUpMessage(draft.name, `${base}/cadastro?retomar=${draftToken(draft.id)}`));
      sent += 1;
    } catch {
      logProtectedFailure("[cadastro] follow-up não enviado");
    }
  }
  return sent;
}
