/**
 * Bloqueio de números: contatos que o agente simplesmente ignora.
 *
 * "Ignorar" aqui é literal e é o ponto todo: a mensagem não vira conversa, não
 * vira lead, não gasta LLM e **não recebe resposta nenhuma** — nem um "não
 * posso falar". Quem foi bloqueado não deve descobrir que foi; um aviso
 * automático transformaria o bloqueio num convite a insistir.
 *
 * Por que uma tabela e não uma flag no Lead: o caso comum é bloquear um número
 * que ainda não escreveu (o ex-fornecedor que vai ligar, o número de spam que
 * já mandou para o vizinho). Esperar virar lead para poder bloquear chegaria
 * sempre tarde demais — e o filtro precisa rodar ANTES de criar lead/conversa.
 */

import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { canonicalPhone } from "./contact-phone";
import { isContactSuppressed, manualBlockFilter } from "./contact-suppression";
export { canonicalPhone } from "./contact-phone";

/** Teto por conta. Existe para conter engano de colar uma lista inteira, não
 *  para racionar: quem bloqueia mais que isso está querendo outra coisa
 *  (ignorar grupos, pausar o agente) e a tela sugere isso no erro. */
export const MAX_BLOCKED_NUMBERS = 200;

/** Número plausível o bastante para virar regra de bloqueio. Curto demais
 *  casaria com muita coisa por causa da canonicalização — "9" bloquearia
 *  qualquer um. */
export function isBlockablePhone(value: string): boolean {
  return canonicalPhone(value).length >= 8;
}

/**
 * Este número está bloqueado nesta conta?
 *
 * Consulta por chave única (tenantId + forma canônica) — é o que justifica a
 * tabela: roda a cada mensagem que entra no webhook.
 *
 * O webhook não deve retornar 500 para a Evolution. Quando a supressão está
 * configurada, uma falha de leitura suspende o contato até ser possível conferir.
 */
export async function isPhoneBlocked(tenantId: string, phone: string): Promise<boolean> {
  const canonical = canonicalPhone(phone);
  if (!canonical) return false;

  try {
    const hit = await prisma.whatsappBlockedNumber.findUnique({
      where: { tenantId_phone: { tenantId, phone: canonical } },
      select: { id: true },
    });
    if (hit) return true;
  } catch {
    logProtectedFailure("[whatsapp blocklist] falha ao consultar bloqueio");
    // Preserve o tratamento legado do bloqueio manual fora das instalações com supressão.
    return Boolean(process.env.LGPD_SUPPRESSION_KEY);
  }
  try {
    return await isContactSuppressed(prisma, tenantId, phone);
  } catch {
    logProtectedFailure("[whatsapp blocklist] não foi possível conferir a supressão");
    return true;
  }
}

export type BlockedNumber = {
  id: string;
  /** Forma canônica guardada (só dígitos) — use `formatBlockedPhone` na tela. */
  phone: string;
  label: string | null;
  createdAt: Date;
};

export async function listBlockedNumbers(tenantId: string): Promise<BlockedNumber[]> {
  return prisma.whatsappBlockedNumber.findMany({
    where: { tenantId, ...manualBlockFilter },
    orderBy: { createdAt: "desc" },
    select: { id: true, phone: true, label: true, createdAt: true },
  });
}

export { formatBlockedPhone } from "./blocklist-input";
