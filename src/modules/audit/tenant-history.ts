import { isIP } from "node:net";
import type { Prisma } from "@prisma/client";
import { isCalendarDate } from "@/lib/calendar-date";
import { hasPermission, isTeamRoleKey, TEAM_ROLE_LABELS } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import type { Member } from "@/lib/session";
import { RETENTION_PREVIEW_LABELS, RETENTION_PURGE_LABELS } from "@/modules/privacy/retention-shape";
import { parseLocalDateTime } from "@/modules/scheduling/time";
import { unitsOfMember } from "@/modules/units/units";
import { AUDIT_EVENTS, eventLabel } from "./events";

const SUPPORT_EVENTS = [
  "admin.impersonated", "admin.impersonation_ended", "admin.support_access_started", "admin.support_access_ended",
  "admin.support_conversations_requested", "admin.support_conversation_list_viewed", "admin.support_conversation_viewed",
  "admin.support_audio_viewed", "admin.support_write_enabled", "admin.support_clinic_name_updated",
];
const OWNER_SUPPORT_EVENTS = [
  "admin.support_conversations_approved", "admin.support_conversations_denied", "admin.support_conversations_revoked",
  "admin.support_conversations_policy_changed",
];
const SUPPORT_REASON_EVENTS = new Set([
  "admin.support_access_started", "admin.support_conversations_requested", "admin.support_write_enabled", "admin.support_clinic_name_updated",
]);
const CLINIC_EVENTS = Object.entries(AUDIT_EVENTS)
  .filter(([key, value]) => value.group !== "admin" || SUPPORT_EVENTS.includes(key) || OWNER_SUPPORT_EVENTS.includes(key))
  .map(([key]) => key);
const UNIT_EVENTS = CLINIC_EVENTS.filter((key) =>
  key === "conversation.message_sent" || key.startsWith("crm.") || key.startsWith("handoff."),
);
const PAGE_SIZE = 50;
const PANEL_ZONE = "America/Sao_Paulo";
const ID = /^[a-z0-9_-]{1,100}$/i;
const EMPTY_PAGE = { rows: [], nextCursor: null };

type FilterName = "pessoa" | "evento" | "unidade" | "de" | "ate" | "cursor";
export type TenantAuditFilters = Partial<Record<FilterName, string>>;
export type TenantAuditRow = {
  id: string;
  createdAt: Date;
  eventLabel: string;
  actorLabel: string;
  roleLabel: string;
  unitLabel: string | null;
  ip: string | null;
  changes: { field: string; before: string; after: string }[];
  supportDetail?: { reason: string; ticket: string };
  retentionSummary?: string[];
};
type AuditScope = {
  member: Member;
  unitIds: string[] | null;
  units: { id: string; name: string }[];
};

export function tenantAuditFilters(input: Record<string, string | string[] | undefined> | URLSearchParams): TenantAuditFilters {
  const fields: Record<FilterName, (value: string) => boolean> = {
    pessoa: (value) => ID.test(value),
    evento: (value) => /^[a-z0-9_.]{1,100}$/i.test(value),
    unidade: (value) => ID.test(value),
    de: isCalendarDate,
    ate: isCalendarDate,
    cursor: (value) => Boolean(readCursor(value)),
  };
  const result: TenantAuditFilters = {};
  for (const key of Object.keys(fields) as FilterName[]) {
    const value = input instanceof URLSearchParams ? input.getAll(key) : input[key];
    const text = Array.isArray(value) ? (value.length === 1 ? value[0] : undefined) : value;
    if (text && fields[key](text)) result[key] = text;
  }
  return result;
}

function readCursor(value: string) {
  if (!/^[A-Za-z0-9_-]{1,220}$/.test(value)) return null;
  const [time, id, extra] = Buffer.from(value, "base64url").toString("utf8").split("|");
  if (extra !== undefined || !id || !ID.test(id)) return null;
  const createdAt = new Date(time);
  return Number.isFinite(+createdAt) && createdAt.toISOString() === time ? { createdAt, id } : null;
}

export async function tenantAuditScope(member: Member): Promise<AuditScope | null> {
  const { tenantId } = member;
  if (!tenantId || member.impersonating || !hasPermission(member, "auditoria:ver")) return null;

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
  if (tenant?.status !== "active") return null;
  const assigned = await unitsOfMember(tenantId, member.userId, member.teamRole);
  const units = await prisma.unit.findMany({
    where: { tenantId, ...(assigned ? { id: { in: assigned }, active: true } : {}) },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  return { member, units, unitIds: assigned ? units.map(({ id }) => id) : null };
}

export async function tenantAuditOptions(scope: AuditScope) {
  const { tenantId } = scope.member;
  const users = await prisma.user.findMany({
    where: {
      tenantId, role: "OWNER",
      ...(scope.unitIds ? { units: { some: { tenantId, unitId: { in: scope.unitIds } } } } : {}),
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true },
  });
  return {
    actors: [{ id: "suporte", name: "Suporte Mavellium" },
      ...users.map(({ id, name }) => ({ id, name: name?.trim() || "Pessoa da equipe" }))],
    units: scope.units,
    events: CLINIC_EVENTS.map((id) => ({ id, name: eventLabel(id) })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
  };
}

const supportWhere: Prisma.AuditLogWhereInput = { OR: [{ impersonated: true }, { event: { in: SUPPORT_EVENTS } }] };

/** Só alvo Unit ou a unidade congelada por um escritor conhecido entregam escopo. */
function unitWhere(ids: string[]): Prisma.AuditLogWhereInput {
  return {
    OR: [
      { targetType: "Unit", targetId: { in: ids } },
      ...ids.map((id) => ({ event: { in: UNIT_EVENTS }, meta: { path: ["unitId"], equals: id } })),
    ],
  };
}

function object(value: Prisma.JsonValue | undefined): Prisma.JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

const BOOL_LABELS = {
  active: "Ativo", enabled: "Habilitado", syncEnabled: "Sincronização", googleEnabled: "Google Agenda",
  clinicorpEnabled: "Clinicorp", icloudEnabled: "Calendário da Apple",
  supportConversationApprovalRequired: "Exigir aprovação de suporte",
};
function safeValue(key: string, value: Prisma.JsonValue | undefined) {
  if (value === undefined || value === null) return "—";
  if (Object.hasOwn(BOOL_LABELS, key) && typeof value === "boolean") return value ? "Sim" : "Não";
  if (key === "teamRole" && isTeamRoleKey(value)) return TEAM_ROLE_LABELS[value];
  if (key === "name" && typeof value === "string" && value.length <= 120) return value;
  return null;
}

function changesOf(before: Prisma.JsonValue, after: Prisma.JsonValue, event: string) {
  const previous = object(before);
  const next = object(after);
  return Object.entries({
    ...BOOL_LABELS, teamRole: "Papel na equipe", ...(event === "admin.support_clinic_name_updated" && { name: "Nome da clínica" }),
  }).flatMap(([key, field]) => {
    const left = safeValue(key, previous[key]);
    const right = safeValue(key, next[key]);
    return left && right && left !== right ? [{ field, before: left, after: right }] : [];
  });
}

export async function listTenantAuditHistory(scope: AuditScope, filters: TenantAuditFilters) {
  const { tenantId } = scope.member;
  const and: Prisma.AuditLogWhereInput[] = [];
  const where: Prisma.AuditLogWhereInput = { tenantId, tenant: { status: "active" }, event: { in: CLINIC_EVENTS }, AND: and };
  if (filters.evento) {
    if (!CLINIC_EVENTS.includes(filters.evento)) return EMPTY_PAGE;
    and.push({ event: filters.evento });
  }
  if (filters.unidade) {
    if (!scope.units.some(({ id }) => id === filters.unidade)) return EMPTY_PAGE;
    and.push(unitWhere([filters.unidade]));
  } else if (scope.unitIds) {
    and.push(unitWhere(scope.unitIds));
  }
  if (filters.pessoa === "suporte") and.push(supportWhere);
  else if (filters.pessoa) and.push({ actorId: filters.pessoa, NOT: supportWhere });

  const from = filters.de ? parseLocalDateTime(filters.de, "00:00", PANEL_ZONE) : null;
  const endMinute = filters.ate ? parseLocalDateTime(filters.ate, "23:59", PANEL_ZONE) : null;
  const until = endMinute && new Date(+endMinute + 60_000);
  if (from && until && from >= until) return EMPTY_PAGE;
  if (from || until) where.createdAt = { ...(from && { gte: from }), ...(until && { lt: until }) };

  const cursor = filters.cursor && readCursor(filters.cursor);
  if (cursor) and.push({ OR: [
    { createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } },
  ] });
  const records = await prisma.auditLog.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PAGE_SIZE + 1,
    select: {
      id: true, createdAt: true, event: true, actorId: true, actorRole: true, impersonated: true,
      targetType: true, targetId: true, ip: true, before: true, after: true, meta: true,
    },
  });
  const page = records.slice(0, PAGE_SIZE);
  const peopleIds = [...new Set(page.flatMap(({ actorId }) => actorId ? [actorId] : []))];
  const people = peopleIds.length ? await prisma.user.findMany({
    where: { tenantId, role: "OWNER", id: { in: peopleIds } },
    select: { id: true, name: true, teamRole: true },
  }) : [];
  const users = new Map(people.map((user) => [user.id, user]));
  const units = new Map(scope.units.map((unit) => [unit.id, unit.name]));

  const rows: TenantAuditRow[] = page.map((record) => {
    const support = record.impersonated || SUPPORT_EVENTS.includes(record.event);
    const user = !support && record.actorId ? users.get(record.actorId) : undefined;
    const group = record.actorRole === "GROUP" || record.actorRole === "PHONE";
    const system = record.actorRole === "SYSTEM";
    const actorLabel = support ? "Suporte Mavellium" : user?.name?.trim()
      || (system ? "Fechai" : group ? "Atendimento via WhatsApp" : "Pessoa não identificada");
    const roleLabel = support ? "Suporte" : user ? TEAM_ROLE_LABELS[user.teamRole] : system ? "Sistema" : "—";
    const unitId = record.targetType === "Unit" ? record.targetId
      : UNIT_EVENTS.includes(record.event) ? object(record.meta).unitId : null;
    const unitLabel = typeof unitId === "string" ? units.get(unitId) ?? null : null;
    const meta = object(record.meta);
    const { reason, ticket } = meta;
    const retentionLabels = record.event === "privacy.retention_purged" && meta.mode === "purge"
      ? RETENTION_PURGE_LABELS
      : record.event === "privacy.retention_preview_completed" && meta.mode === "preview" ? RETENTION_PREVIEW_LABELS : null;
    const retentionSummary = retentionLabels
      ? Object.entries(retentionLabels).flatMap(([field, label]) => {
          const count = meta[field];
          return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
            ? [`${label} · ${count.toLocaleString("pt-BR")}`]
            : [];
        })
      : [];
    const supportDetail = SUPPORT_REASON_EVENTS.has(record.event)
      && typeof reason === "string" && reason.length >= 12 && reason.length <= 300
      && typeof ticket === "string" && /^[a-z0-9][a-z0-9._-]{0,59}$/i.test(ticket)
      ? { reason, ticket } : undefined;
    return {
      id: record.id, createdAt: record.createdAt, eventLabel: eventLabel(record.event),
      actorLabel, roleLabel, unitLabel,
      ip: user && record.ip && isIP(record.ip) ? record.ip : null,
      changes: changesOf(record.before, record.after, record.event),
      ...(supportDetail && { supportDetail }),
      ...(retentionSummary.length > 0 && { retentionSummary }),
    };
  });
  const last = page.at(-1);
  return {
    rows, nextCursor: records.length > PAGE_SIZE && last
      ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString("base64url") : null,
  };
}
