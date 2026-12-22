import { notFound, redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auth } from "@/auth";
import { hasPermission, sessionCan, sessionTeamRole, type Permission } from "@/lib/permissions";
import { supportPanel } from "@/modules/admin/support-panel";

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
  /** O que a conta não liberou para o suporte. */
  deniedPermissions?: string[];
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
    ...(session.user.deniedPermissions?.length ? { deniedPermissions: session.user.deniedPermissions } : {}),
    actorUserId: session.user.actorUserId ?? session.user.id,
    impersonating: session.user.impersonating === true,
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

export async function requireSuperadmin({ allowSupport = false } = {}) {
  const session = await requireSession();
  if (session.user.role !== "SUPERADMIN") redirect("/inicio");
  // Uma conta por vez: com o painel de um cliente aberto, o admin espera a saída.
  // Usa a mesma leitura de `requireOwner`, senão as duas se chamariam sem parar.
  if (!allowSupport && await supportPanel(session.user.id)) redirect("/inicio");
  return session;
}

/**
 * O superadmin que abriu o painel de um cliente age como o Dono dele, menos no
 * que a conta não liberou. O autor das ações continua sendo ele (SEG-08).
 */
async function supportSession(session: Session): Promise<Session | null> {
  const panel = await supportPanel(session.user.id);
  if (!panel) return null;
  return {
    ...session,
    user: {
      ...session.user,
      id: panel.owner.id,
      email: panel.owner.email,
      role: "OWNER",
      teamRole: "OWNER",
      extraPermissions: [],
      tenantId: panel.tenantId,
      deniedPermissions: panel.deniedPermissions,
      impersonating: true,
      actorUserId: session.user.id,
    },
  };
}

export async function requireOwner() {
  const session = await requireSession();
  if (session.user.role !== "SUPERADMIN") return session;
  return await supportSession(session) ?? redirect("/admin/clientes");
}

// Telas de login/cadastro: quem já está autenticado não deve vê-las de novo.
export async function requireGuest() {
  const session = await auth();
  if (session?.user) {
    redirect(session.user.role === "SUPERADMIN" ? "/admin/clientes" : "/inicio");
  }
}
