import { notFound, redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auth } from "@/auth";
import { getImpersonation, type Impersonation } from "@/lib/impersonation";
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

/**
 * Quem está agindo na conta. Na personificação, `userId` é o cliente (o painel
 * aparece como ele vê) e `actorUserId` é o admin real, que é quem fica como
 * autor e responsável (SEG-08).
 */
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

/** Sobreposição de sessão usada na personificação (ver impersonation.ts). */
function withImpersonation(session: Session, imp: Impersonation): Session {
  return {
    ...session,
    user: {
      ...session.user,
      id: imp.userId,
      email: imp.email,
      role: imp.role,
      tenantId: imp.tenantId,
      // Cookie de antes do SEG-03 não tem o papel: vale como Dono, como era.
      teamRole: isTeamRole(imp.teamRole) ? imp.teamRole : "OWNER",
      extraPermissions: imp.extraPermissions ?? [],
      impersonating: true,
      actorUserId: session.user.id,
    },
  };
}

/** O membro a partir da sessão já resolvida (com ou sem personificação). */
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
  const session = await requireSession();
  // Personificação só vale para quem é SUPERADMIN de verdade — o cookie é
  // assinado e só uma Server Action protegida cria/edita. O resto da sessão
  // segue a sessão real do JWT.
  const impersonation = await getImpersonation();
  if (impersonation && session.user.role === "SUPERADMIN") {
    const overlay = withImpersonation(session, impersonation);
    return { session: overlay, tenantId: impersonation.tenantId, member: memberOf(overlay) };
  }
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
  if (!sessionCan(session.user, permission)) throw new PermissionDeniedError(permission);
}

/** Mesma regra para telas e layouts: sem permissão, a tela não existe (404). */
export async function requirePagePermission(permission: Permission) {
  const context = await requireTenant();
  if (!hasPermission(context.member, permission)) notFound();
  return context;
}

export async function requireSuperadmin() {
  const session = await requireSession();
  if (session.user.role !== "SUPERADMIN") redirect("/inicio");
  return session;
}

// Área do cliente: superadmin não usa o dashboard de tenant — vai direto ao
// painel dele. Na personificação (cookie válido) ele entra no painel do
// cliente com a identidade sobreposta.
export async function requireOwner() {
  const session = await requireSession();
  const impersonation = await getImpersonation();
  if (session.user.role === "SUPERADMIN" && !impersonation) redirect("/admin/clientes");
  if (impersonation && session.user.role === "SUPERADMIN") {
    return withImpersonation(session, impersonation);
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
