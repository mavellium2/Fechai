import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { maskPhone } from "@/modules/crm/trail";
import { AUDIT_GROUPS, AUDIT_EVENTS, eventLabel, type AuditGroup } from "@/modules/audit/events";

/**
 * Leitura da trilha para o painel do admin.
 *
 * Paginação por CURSOR, não por `skip`/`take`: a tabela cresce por cima (evento
 * novo entra no topo), e um offset numa lista que muda enquanto se navega pula
 * e repete linhas. Com cursor, "carregar mais" continua exatamente de onde
 * parou mesmo que dez eventos tenham chegado no meio.
 */

/**
 * Recorte da trilha.
 *
 * Listas, não valores únicos, nos campos de recorte: dentro do mesmo campo os
 * valores são OU ("admin OU sistema"), e entre campos, E — a mesma regra da
 * lista de contas, porque a pergunta real de quem investiga costuma ser
 * composta. Lista vazia = campo não filtra.
 */
export type AuditFilters = {
  /** Busca em e-mail do ator, nome da conta, rótulo do alvo e IP. */
  search?: string;
  /** Chaves de evento (`AUDIT_EVENTS`). */
  events?: string[];
  /** Grupos do catálogo — atalho para "todos os eventos de agente". */
  groups?: AuditGroup[];
  /** "admin" | "cliente" | "sistema" — quem agiu. */
  actors?: string[];
  /** create | update | delete | auth | access — a natureza do evento. */
  kinds?: string[];
  tenantId?: string;
  actorId?: string;
  /** Só o que ainda pode ser desfeito. */
  onlyRevertible?: boolean;
  /** Janela: dias para trás a partir de agora. */
  days?: number;
  cursor?: string;
  take?: number;
};

export const AUDIT_PAGE_SIZE = 50;
/** Teto absoluto: o `take` vem da URL e um número livre varreria a tabela. */
const MAX_PAGE_SIZE = 200;

export type AuditRow = Awaited<ReturnType<typeof listAuditLogs>>["rows"][number];

const reversalSelect = { id: true, createdAt: true, actorEmail: true } as const;
type Reversal = Prisma.AuditLogGetPayload<{ select: typeof reversalSelect }>;
type ReversalStatus = {
  reversal: Reversal | null;
  revertedAt: Date | null;
  revertedByEmail: string | null;
  revertLogId: string | null;
};

/** A entrada de reversão nova é a fonte do status. Eventos anteriores conservam as marcas legadas. */
function withReversalStatus<Row extends ReversalStatus>({ reversal, ...row }: Row) {
  return {
    ...row,
    revertedAt: reversal ? reversal.createdAt : row.revertedAt,
    revertedByEmail: reversal ? reversal.actorEmail : row.revertedByEmail,
    revertLogId: reversal ? reversal.id : row.revertLogId,
  };
}

export async function listAuditLogs(filters: AuditFilters = {}) {
  const take = Math.min(filters.take ?? AUDIT_PAGE_SIZE, MAX_PAGE_SIZE);
  const where = buildWhere(filters);

  const readRows = () => prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    // Uma linha a mais que a página só para saber se existe próxima — mais
    // barato que um count() sobre a tabela inteira a cada carregamento.
    take: take + 1,
    ...(filters.cursor ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    select: {
      id: true,
      createdAt: true,
      event: true,
      kind: true,
      tenantId: true,
      tenantName: true,
      actorId: true,
      actorEmail: true,
      actorRole: true,
      impersonated: true,
      targetType: true,
      targetId: true,
      targetLabel: true,
      before: true,
      after: true,
      meta: true,
      ip: true,
      revertible: true,
      revertedAt: true,
      revertedByEmail: true,
      revertLogId: true,
      reversal: { select: reversalSelect },
    },
  });
  const rows = await (filters.tenantId
    ? readRows()
    : systemScope("trilha de auditoria global do superadmin", readRows));

  const hasMore = rows.length > take;
  const page = hasMore ? rows.slice(0, take) : rows;
  const labeled = await withLeadLabels(page);

  return {
    rows: labeled.map((row) => ({ ...withReversalStatus(row), label: eventLabel(row.event) })),
    nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export const LEAD_NOT_FOUND = "Lead não encontrado (pode ter sido excluído)";

type TargetRow = { tenantId: string | null; targetType: string | null; targetId: string | null; targetLabel: string | null };

/** Evento sobre um lead que não gravou rótulo: só o id diz quem é. */
function unlabeledLead({ tenantId, targetType, targetId, targetLabel }: TargetRow) {
  return targetType === "Lead" && !targetLabel && tenantId && targetId ? { tenantId, leadId: targetId } : null;
}

/**
 * Diz quem é o lead dos eventos que só guardam o id (a trilha do CRM e do
 * transbordo, `crm/trail.ts`). O nome é lido na hora e nunca gravado no log:
 * vale o cadastro de agora e some junto com o lead. O telefone sai mascarado, e
 * cada ramo da busca fica preso à conta do próprio evento.
 */
async function withLeadLabels<Row extends TargetRow>(rows: Row[]) {
  const wanted = new Map<string, Set<string>>();
  for (const row of rows) {
    const ref = unlabeledLead(row);
    if (ref) wanted.set(ref.tenantId, (wanted.get(ref.tenantId) ?? new Set()).add(ref.leadId));
  }
  const leads = wanted.size
    ? await prisma.lead.findMany({
        where: { OR: [...wanted].map(([tenantId, ids]) => ({ tenantId, id: { in: [...ids] } })) },
        select: { id: true, tenantId: true, name: true, phone: true },
      })
    : [];
  const labels = new Map(leads.map((lead) => [
    `${lead.tenantId}:${lead.id}`,
    [lead.name?.trim() || "Contato sem nome", maskPhone(lead.phone)].filter(Boolean).join(" · "),
  ]));

  return rows.map((row) => {
    const ref = unlabeledLead(row);
    return { ...row, leadLabel: ref ? (labels.get(`${ref.tenantId}:${ref.leadId}`) ?? LEAD_NOT_FOUND) : null };
  });
}

export async function getAuditLog(id: string) {
  const row = await systemScope("detalhe da trilha de auditoria global do superadmin", () => prisma.auditLog.findUnique({
    where: { id },
    include: { reversal: { select: reversalSelect } },
  }));
  return row ? { ...withReversalStatus(row), label: eventLabel(row.event) } : null;
}

/** Últimos eventos de uma conta — usado no painel lateral de /admin/clientes. */
export async function recentTenantActivity(tenantId: string, take = 8) {
  const rows = await prisma.auditLog.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      createdAt: true,
      event: true,
      actorEmail: true,
      actorRole: true,
      impersonated: true,
      targetLabel: true,
    },
  });
  return rows.map((row) => ({ ...row, label: eventLabel(row.event) }));
}

/** Rótulo da tela → papel gravado na linha. */
const ACTOR_ROLE: Record<string, string> = {
  admin: "SUPERADMIN",
  cliente: "OWNER",
  sistema: "SYSTEM",
};

function buildWhere(filters: AuditFilters): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = {};
  const and: Prisma.AuditLogWhereInput[] = [];

  if (filters.tenantId) where.tenantId = filters.tenantId;
  if (filters.actorId) where.actorId = filters.actorId;

  // Grupos e eventos se combinam pela INTERSEÇÃO: escolher o grupo "Agente" e
  // o evento "Excluiu um agente" deve devolver só a exclusão, não o grupo
  // inteiro. Dentro de cada um deles, porém, vale a união — "Agente OU Conta".
  const eventKeys = new Set<string>();
  if (filters.groups?.length) {
    for (const [key, def] of Object.entries(AUDIT_EVENTS)) {
      if (filters.groups.includes(def.group)) eventKeys.add(key);
    }
  }
  if (filters.events?.length) {
    const chosen = filters.events.filter((e) => e in AUDIT_EVENTS);
    if (chosen.length) {
      if (eventKeys.size) {
        for (const key of [...eventKeys]) if (!chosen.includes(key)) eventKeys.delete(key);
      } else {
        chosen.forEach((key) => eventKeys.add(key));
      }
    }
  }
  if (eventKeys.size) where.event = { in: [...eventKeys] };

  // O papel guardado na linha, não o rótulo da tela: "cliente" é OWNER,
  // "admin" é SUPERADMIN, "sistema" é o que a plataforma faz sozinha.
  if (filters.actors?.length) {
    const roles = filters.actors
      .map((a) => ACTOR_ROLE[a])
      .filter((r): r is string => Boolean(r));
    if (roles.length) where.actorRole = { in: roles };
  }

  if (filters.kinds?.length) where.kind = { in: filters.kinds };

  // O catálogo permite a reversão enquanto o evento não tem marca legada
  // nem uma entrada de reversão vinculada.
  if (filters.onlyRevertible) {
    where.revertible = true;
    where.revertedAt = null;
    where.reversal = { is: null };
  }

  if (filters.days && filters.days > 0) {
    where.createdAt = { gte: new Date(Date.now() - filters.days * 86_400_000) };
  }

  const search = filters.search?.trim();
  if (search) {
    and.push({
      OR: [
        { actorEmail: { contains: search, mode: "insensitive" } },
        { tenantName: { contains: search, mode: "insensitive" } },
        { targetLabel: { contains: search, mode: "insensitive" } },
        { ip: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  if (and.length) where.AND = and;
  return where;
}

/** Opções do filtro, montadas do catálogo — nunca uma lista paralela na tela. */
export function auditFilterOptions() {
  return {
    groups: (Object.keys(AUDIT_GROUPS) as AuditGroup[]).map((key) => ({
      key,
      label: AUDIT_GROUPS[key],
    })),
  };
}
