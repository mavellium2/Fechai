import { prisma } from "@/lib/prisma";
import { planOf } from "./plans";
import { teamMemberWhere } from "@/modules/team/members";

/**
 * Limites de equipe e estrutura por plano (SEG-22), ainda sem cobrança.
 *
 * O teto é o do plano (`maxUsers`, `maxUnits`, `maxWhatsappNumbers`) ou o
 * override do admin no `Tenant`, que vence o plano (mesmo desenho da cota de
 * mensagens). Conferido no servidor ao convidar ou reativar alguém, ao criar
 * unidade e ao conectar número. Convite em aberto reserva vaga de usuário.
 */

export type TeamLimitKind = "users" | "units" | "whatsappNumbers";

export type TeamLimit = { used: number; limit: number };

export type TeamLimits = Record<TeamLimitKind, TeamLimit>;

const LABELS: Record<TeamLimitKind, { one: string; many: string }> = {
  users: { one: "pessoa na equipe", many: "pessoas na equipe" },
  units: { one: "unidade", many: "unidades" },
  whatsappNumbers: { one: "número de WhatsApp", many: "números de WhatsApp" },
};

export function limitLabel(kind: TeamLimitKind, count: number): string {
  return `${count} ${count === 1 ? LABELS[kind].one : LABELS[kind].many}`;
}

export async function teamLimits(tenantId: string, now = new Date()): Promise<TeamLimits> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { planKey: true, userLimitOverride: true, unitLimitOverride: true, whatsappNumberLimitOverride: true },
  });
  const plan = planOf(tenant?.planKey);
  const [members, invites, units, numbers] = await Promise.all([
    prisma.user.count({ where: teamMemberWhere(tenantId) }),
    prisma.invitation.count({ where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } } }),
    prisma.unit.count({ where: { tenantId, active: true } }),
    // Número conectado é o que tem identificação no provedor (QR lido ou Meta ligada).
    prisma.whatsappInstance.count({ where: { tenantId, externalId: { not: null } } }),
  ]);
  return {
    users: { used: members + invites, limit: tenant?.userLimitOverride ?? plan.maxUsers },
    units: { used: Math.max(units, 1), limit: tenant?.unitLimitOverride ?? plan.maxUnits },
    whatsappNumbers: { used: numbers, limit: tenant?.whatsappNumberLimitOverride ?? plan.maxWhatsappNumbers },
  };
}

/**
 * Mensagem para a tela quando acrescentar mais um passa do limite; `null`
 * quando cabe. `extra` é quanto a ação acrescenta (1 por padrão).
 */
export async function teamLimitProblem(tenantId: string, kind: TeamLimitKind, extra = 1): Promise<string | null> {
  const limits = await teamLimits(tenantId);
  const { used, limit } = limits[kind];
  if (used + extra <= limit) return null;
  return `O plano da conta permite ${limitLabel(kind, limit)}. Para ir além, fale com o suporte para mudar de plano.`;
}
