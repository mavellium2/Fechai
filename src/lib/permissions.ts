/**
 * Catálogo de permissões do painel e matriz por papel na equipe (SEG-05,
 * ADR-006). Sempre conferido no servidor: `requirePermission` nas actions e
 * rotas, `requirePagePermission` nos layouts e páginas. Menu e botões leem a
 * mesma matriz só para esconder o que a pessoa não pode usar.
 *
 * O papel é o da equipe (`User.teamRole`), não o da plataforma (`User.role`).
 * Papel desconhecido ou ausente não tem permissão nenhuma (negar por padrão).
 * No painel de um cliente, o suporte tem o papel do Dono menos o que a conta não
 * liberou (`deniedPermissions`, SEG-19).
 */
export const PERMISSIONS = {
  "perfil:responder": "Responder às perguntas do próprio perfil",
  "conversas:ver": "Ver conversas e contatos",
  "conversas:atender": "Assumir, responder e transferir conversas e editar dados do contato",
  "agenda:operar": "Usar a agenda: marcar, confirmar, cancelar e registrar comparecimento",
  "agentes:configurar": "Configurar agentes, base de conhecimento, área de atendimento e respostas às perguntas",
  "integracoes:gerenciar": "Conectar WhatsApp, calendários e integrações",
  "disparos:gerenciar": "Criar e enviar Disparos",
  "campanhas:gerenciar": "Criar e editar campanhas",
  "relatorios:ver": "Ver relatórios e o financeiro",
  "relatorios:editar": "Editar valores e premissas dos relatórios",
  "crm:ver": "Ver o CRM",
  "crm:operar": "Mover cards, atribuir, etiquetar e registrar no CRM",
  "crm:configurar": "Configurar etapas, motivos de perda e prazos do transbordo",
  "perguntas:ver": "Ver as perguntas que o agente não soube responder",
  "pacientes:lgpd": "Exportar ou excluir os dados de um contato",
  "usuarios:gerenciar": "Convidar e gerenciar a equipe",
  "auditoria:ver": "Ver o histórico de auditoria",
  "seguranca:propria": "Gerenciar a verificação em duas etapas do próprio login",
  "conta:gerenciar": "Plano, cobrança, configuração inicial e excluir a conta",
} as const;

export type Permission = keyof typeof PERMISSIONS;

export const TEAM_ROLE_LABELS = {
  OWNER: "Dono",
  ADMIN: "Admin",
  AGENT: "Atendente",
  VIEWER: "Visualizador",
} as const;

export type TeamRoleKey = keyof typeof TEAM_ROLE_LABELS;

const ALL = Object.keys(PERMISSIONS) as Permission[];

/**
 * A matriz do SEG-05. Admin tem tudo menos plano/cobrança/excluir a conta (e,
 * na tela Equipe, não mexe em Dono — trava da própria action). Atendente atende
 * e agenda. Visualizador só lê conversas, CRM e relatórios.
 */
const MATRIX: Record<TeamRoleKey, readonly Permission[]> = {
  OWNER: ALL,
  ADMIN: ALL.filter((permission) => permission !== "conta:gerenciar"),
  AGENT: ["perfil:responder", "conversas:ver", "conversas:atender", "agenda:operar", "crm:ver", "crm:operar", "perguntas:ver", "seguranca:propria"],
  VIEWER: ["perfil:responder", "conversas:ver", "crm:ver", "relatorios:ver", "seguranca:propria"],
};

export function isTeamRoleKey(role: unknown): role is TeamRoleKey {
  return typeof role === "string" && Object.hasOwn(MATRIX, role);
}

/**
 * O papel que vale para uma sessão. Ausente só em sessão de antes do SEG-03 (o
 * callback do Auth.js sempre preenche hoje): vale Dono, como era. Presente e
 * desconhecido nunca vira papel: `"NONE"`, sem permissão nenhuma.
 */
export function sessionTeamRole(teamRole: unknown): TeamRoleKey | "NONE" {
  if (teamRole === undefined || teamRole === null) return "OWNER";
  return isTeamRoleKey(teamRole) ? teamRole : "NONE";
}

/**
 * Permissões que podem ser dadas a uma pessoa além do papel. Ficam de fora a
 * conta (plano, cobrança, excluir) e a gestão da equipe: quem pudesse gerir a
 * equipe sem ser Dono ou Admin poderia se promover.
 */
export const GRANTABLE_PERMISSIONS: readonly Permission[] = ALL.filter(
  (permission) => permission !== "conta:gerenciar" && permission !== "usuarios:gerenciar" && permission !== "seguranca:propria",
);

/** O que cada permissão precisa ter junto para fazer sentido. */
const REQUIRES: Partial<Record<Permission, Permission>> = {
  "conversas:atender": "conversas:ver",
  "relatorios:editar": "relatorios:ver",
  "crm:operar": "crm:ver",
  "crm:configurar": "crm:ver",
};

/** Quem é conferido: o papel sozinho, ou o papel com as permissões extras da pessoa. */
export type Grantee = { teamRole?: unknown; extraPermissions?: unknown; deniedPermissions?: readonly string[] };

/** As extras válidas de uma lista qualquer (banco, token): o que não é concedível some. */
export function grantedPermissions(extra: unknown): Permission[] {
  if (!Array.isArray(extra)) return [];
  return GRANTABLE_PERMISSIONS.filter((permission) => extra.includes(permission));
}

/** O que guardar como extra: só o concedível, com as dependências, e sem repetir o que o papel já dá. */
export function extrasFor(teamRole: TeamRoleKey, wanted: readonly unknown[]): Permission[] {
  const chosen = new Set(grantedPermissions(wanted));
  for (const permission of [...chosen]) {
    const needed = REQUIRES[permission];
    if (needed) chosen.add(needed);
  }
  return GRANTABLE_PERMISSIONS.filter((permission) => chosen.has(permission) && !MATRIX[teamRole].includes(permission));
}

/** Atalho para quem tem a sessão: `can(session.user, "crm:ver")`. */
export function sessionCan(user: Grantee, permission: Permission): boolean {
  return hasPermission({ ...user, teamRole: sessionTeamRole(user.teamRole) }, permission);
}

export function hasPermission(who: string | Grantee | null | undefined, permission: Permission): boolean {
  const { teamRole, extraPermissions, deniedPermissions }: Grantee = typeof who === "object" && who ? who : { teamRole: who };
  // Papel desconhecido nega tudo, com ou sem extra.
  if (!isTeamRoleKey(teamRole) || deniedPermissions?.includes(permission)) return false;
  return MATRIX[teamRole].includes(permission) || grantedPermissions(extraPermissions).includes(permission);
}

/** Tudo o que o papel pode, para o menu e os botões. */
export function permissionsOf(teamRole: string | null | undefined): Permission[] {
  return isTeamRoleKey(teamRole) ? [...MATRIX[teamRole]] : [];
}

/** Papéis que têm a permissão (ex.: para quem transferir uma conversa). */
export function teamRolesWith(permission: Permission): TeamRoleKey[] {
  return (Object.keys(MATRIX) as TeamRoleKey[]).filter((role) => MATRIX[role].includes(permission));
}

/** Filtro de banco para "quem pode isto": pelo papel ou por permissão extra. */
export function whereCan(permission: Permission) {
  const byRole = { teamRole: { in: teamRolesWith(permission) } };
  return GRANTABLE_PERMISSIONS.includes(permission) ? { OR: [byRole, { extraPermissions: { has: permission } }] } : byRole;
}
