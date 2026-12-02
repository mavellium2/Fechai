/**
 * Catálogo de permissões do painel e matriz por papel na equipe (SEG-05,
 * ADR-006). Sempre conferido no servidor: `requirePermission` nas actions e
 * rotas, `requirePagePermission` nos layouts e páginas. Menu e botões leem a
 * mesma matriz só para esconder o que a pessoa não pode usar.
 *
 * O papel é o da equipe (`User.teamRole`), não o da plataforma (`User.role`).
 * Papel desconhecido ou ausente não tem permissão nenhuma (negar por padrão).
 * O superadmin só entra no painel da clínica personificando, e aí vale o papel
 * do usuário personificado.
 */
export const PERMISSIONS = {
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
  AGENT: ["conversas:ver", "conversas:atender", "agenda:operar", "crm:ver", "crm:operar", "perguntas:ver"],
  VIEWER: ["conversas:ver", "crm:ver", "relatorios:ver"],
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

/** Atalho para quem tem a sessão: `can(session.user, "crm:ver")`. */
export function sessionCan(user: { teamRole?: unknown }, permission: Permission): boolean {
  return hasPermission(sessionTeamRole(user.teamRole), permission);
}

export function hasPermission(teamRole: string | null | undefined, permission: Permission): boolean {
  if (!isTeamRoleKey(teamRole)) return false;
  return MATRIX[teamRole].includes(permission);
}

/** Tudo o que o papel pode, para o menu e os botões. */
export function permissionsOf(teamRole: string | null | undefined): Permission[] {
  return isTeamRoleKey(teamRole) ? [...MATRIX[teamRole]] : [];
}

/** Papéis que têm a permissão (ex.: para quem transferir uma conversa). */
export function teamRolesWith(permission: Permission): TeamRoleKey[] {
  return (Object.keys(MATRIX) as TeamRoleKey[]).filter((role) => MATRIX[role].includes(permission));
}
