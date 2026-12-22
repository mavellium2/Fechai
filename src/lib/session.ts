import { notFound, redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { currentSupportAccess } from "@/modules/admin/support-access";
import { hasPermission, sessionCan, sessionTeamRole, type Permission } from "@/lib/permissions";

// Guards de sessão para Server Components / route handlers.
// Regra de ouro: nunca acessar dados sem passar por um destes helpers,
// que garantem tenantId/role antes de qualquer query.
//
// Usuário desativado não chega aqui: o callback `jwt` (src/auth.ts) confere a
// situação no banco a cada renovação e apaga a sessão (SEG-04).

/** Papéis na equipe da clínica (SEG-03). Espelha o enum `TeamRole` do schema. */
export const TEAM_ROLES = ["OWNER", "ADMIN", "AGENT", "VIEWER"] as const;
export type TeamRoleName = (typeof TEAM_ROLES)[number];

export function isTeamRole(value: unknown): value is TeamRoleName {
  return typeof value === "string" && (TEAM_ROLES as readonly string[]).includes(value);
}

/** Quem está agindo na conta, a partir da identidade autenticada. */
export type Member = {
  userId: string;
  tenantId: string;
  /** Um de `TEAM_ROLES`, ou `"NONE"` (papel inválido, sem permissão nenhuma). */
  teamRole: TeamRoleName | "NONE";
  /** Permissões dadas à pessoa além do papel; ausente quando não há nenhuma. */
  extraPermissions?: string[];
  actorUserId: string;
  impersonating: boolean;
};

/**
 * O papel na equipe da sessão. Ausente só em sessão de antes do SEG-03 (o
 * callback do Auth.js sempre preenche hoje): vale Dono, como era. Presente e
 * desconhecido nunca vira papel: fica sem permissão nenhuma.
 */
export function teamRoleOf(session: Session): TeamRoleName | "NONE" {
  return sessionTeamRole(session.user.teamRole);
}

export async function requireSession() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  return session;
}

/** O membro a partir da sessão autenticada. */
export function memberOf(session: Session): Member {
  return {
    userId: session.user.id,
    tenantId: session.user.tenantId,
    teamRole: teamRoleOf(session),
    ...(session.user.extraPermissions?.length ? { extraPermissions: session.user.extraPermissions } : {}),
    actorUserId: session.user.actorUserId ?? session.user.id,
    impersonating: Boolean(session.user.impersonating),
  };
}

export async function requireTenant() {
  const session = await requireOwner();
  return { session, tenantId: session.user.tenantId, member: memberOf(session) };
}

/** Ação recusada pelo papel na equipe (SEG-05). A mensagem é curta e sem detalhe. */
export class PermissionDeniedError extends Error {
  readonly permission: Permission;
  constructor(permission: Permission) {
    super("Sem permissão para esta ação.");
    this.name = "PermissionDeniedError";
    this.permission = permission;
  }
}

/**
 * Porteira de toda Server Action e rota `/api` do painel (SEG-05): a sessão da
 * conta e a permissão do papel na equipe. Esconder o botão não basta; é aqui
 * que o servidor recusa.
 */
export async function requirePermission(permission: Permission) {
  const context = await requireTenant();
  if (!hasPermission(context.member, permission)) throw new PermissionDeniedError(permission);
  return context;
}

/** Para quem já tem a sessão em mãos (ex.: depois de `requireProductAccess`). */
export function assertPermission(session: Session, permission: Permission): void {
  if (session.user.role === "SUPERADMIN" || !sessionCan(session.user, permission)) {
    throw new PermissionDeniedError(permission);
  }
}

/** Mesma regra para telas e layouts: sem permissão, a tela não existe (404). */
export async function requirePagePermission(permission: Permission) {
  const context = await requireTenant();
  if (!hasPermission(context.member, permission)) notFound();
  return context;
}

/** `allowSupport` ficou só por compatibilidade: o superadmin acessa a área administrativa com ou sem suporte aberto. */
export async function requireSuperadmin(options: { allowSupport?: boolean } = {}) {
  void options;
  const session = await requireSession();
  if (session.user.role !== "SUPERADMIN") redirect("/inicio");
  if (session.user.totpVerified !== true) redirect("/login");
  return session;
}

/**
 * Superadmin com acesso de suporte aberto (chamado, motivo, aviso ao Dono e
 * trilha já registrados) entra no painel da clínica como o Dono dela. `userId`
 * é o Dono, `actorUserId` continua sendo o superadmin real, que é quem fica
 * como autor das ações (SEG-08).
 */
async function supportOverlay(session: Session): Promise<Session | null> {
  const access = await currentSupportAccess(session.user.id);
  if (!access) return null;
  const owner = await prisma.user.findFirst({
    where: { tenantId: access.tenantId, role: "OWNER", active: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true, role: true, teamRole: true, extraPermissions: true },
  });
  if (!owner) return null;
  return {
    ...session,
    user: {
      ...session.user,
      id: owner.id,
      email: owner.email,
      role: owner.role,
      tenantId: access.tenantId,
      teamRole: isTeamRole(owner.teamRole) ? owner.teamRole : "OWNER",
      extraPermissions: owner.extraPermissions ?? [],
      impersonating: true,
      actorUserId: session.user.id,
    },
  };
}

// Superadmin sem acesso de suporte aberto usa a área administrativa.
export async function requireOwner() {
  const session = await requireSession();
  if (session.user.role === "SUPERADMIN") {
    const overlay = session.user.totpVerified === true ? await supportOverlay(session) : null;
    if (!overlay) redirect("/admin/clientes");
    return overlay;
  }
  return session;
}

// Telas de login/cadastro: quem já está autenticado não deve vê-las de novo.
export async function requireGuest() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "SUPERADMIN" ? "/admin/clientes" : "/inicio");
  }
}
