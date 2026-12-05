import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { revokeSessions } from "@/modules/auth/session-state";
import { memberLinks } from "@/modules/team/links";

/**
 * Dar e tirar o acesso de SuperAdmin. Quem chama já conferiu `requireSuperadmin`.
 *
 * Conta com um SuperAdmin é tratada como interna (sai da comparação de clientes,
 * sem "Ver como"). Por isso, quem está numa conta de cliente com outras pessoas é
 * movido para a conta de quem promove, em vez de arrastar o cliente junto.
 */

export type Promotion =
  | { ok: true; move: boolean; /** A conta inteira passa a ser interna. */ turnsInternal: boolean; tenantName: string }
  | { ok: false; error: string };

const asPlatform = <T>(task: () => Promise<T>) => systemScope("admin: acesso de SuperAdmin", task);

export async function planPromotion(userId: string, actorTenantId: string): Promise<Promotion> {
  return asPlatform(async () => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, teamRole: true, active: true, tenantId: true, tenant: { select: { name: true, users: { select: { id: true, role: true, teamRole: true, active: true } } } } },
    });
    if (!user) return { ok: false, error: "Usuário não encontrado." };
    if (user.role === "SUPERADMIN") return { ok: false, error: "Essa pessoa já é SuperAdmin." };
    if (!user.active) return { ok: false, error: "Reative o acesso dessa pessoa antes." };
    const others = user.tenant.users.filter((item) => item.id !== userId);
    const internal = user.tenantId === actorTenantId || others.some((item) => item.role === "SUPERADMIN");
    const tenantName = user.tenant.name;
    if (internal || !others.length) return { ok: true, move: false, turnsInternal: !internal, tenantName };
    if (user.teamRole === "OWNER" && !others.some((item) => item.active && item.teamRole === "OWNER")) {
      return { ok: false, error: `Essa pessoa é o único Dono de ${tenantName}. Passe o cargo de Dono a outra antes.` };
    }
    const links = await memberLinks(user.tenantId, userId);
    if (links.length) {
      return { ok: false, error: `Essa pessoa tem histórico em ${tenantName} (${links.map((link) => link.label.toLowerCase()).join(", ")}) e não pode mudar de conta. Crie para ela outro login, com outro e-mail, na conta da Mavellium.` };
    }
    return { ok: true, move: true, turnsInternal: false, tenantName };
  });
}

export async function grantSuperadmin(userId: string, actorTenantId: string) {
  const plan = await planPromotion(userId, actorTenantId);
  if (!plan.ok) return plan;
  const user = await asPlatform(async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, tenantId: true } });
    const tenantId = plan.move ? actorTenantId : before.tenantId;
    await prisma.$transaction(async (tx) => {
      if (plan.move) {
        // O que é da conta antiga não vai junto; na ficha, a pessoa continua sem login.
        await tx.userUnit.deleteMany({ where: { userId, tenantId: before.tenantId } });
        await tx.teamMemberWhatsapp.deleteMany({ where: { userId, tenantId: before.tenantId } });
        await tx.clientPerson.updateMany({ where: { userId, tenantId: before.tenantId }, data: { userId: null } });
      }
      await tx.user.update({ where: { id: userId, tenantId: before.tenantId }, data: { role: "SUPERADMIN", teamRole: "OWNER", extraPermissions: [], tenantId } });
    });
    return { email: before.email, tenantId };
  });
  await revokeSessions(user.tenantId, userId);
  return { ...plan, email: user.email, tenantId: user.tenantId };
}

/** Volta a ser usuário comum, como Dono, na conta em que está. Ninguém tira o próprio acesso. */
export async function revokeSuperadmin(userId: string, actorId: string) {
  if (userId === actorId) return { ok: false as const, error: "Você não pode remover o seu próprio acesso." };
  const user = await asPlatform(() => prisma.user.findFirst({ where: { id: userId, role: "SUPERADMIN" }, select: { email: true, tenantId: true } }));
  if (!user) return { ok: false as const, error: "Essa pessoa não é SuperAdmin." };
  // Quem remove é SuperAdmin e não é o alvo: sempre sobra pelo menos um.
  await asPlatform(() => prisma.user.update({ where: { id: userId, tenantId: user.tenantId }, data: { role: "OWNER" } }));
  await revokeSessions(user.tenantId, userId);
  return { ok: true as const, ...user };
}
