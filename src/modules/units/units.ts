import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Unidades (filiais) da conta (SEG-07, ADR-006).
 *
 * Toda conta tem a "Unidade principal". Ela nasce na primeira leitura
 * (`ensurePrimaryUnit`), sob uma trava por conta para duas requisições ao mesmo
 * tempo não criarem duas, e leva junto as linhas de WhatsApp de antes das
 * unidades (sem `unitId`). Conta que nunca abre unidade continua igual: uma
 * unidade, os mesmos números, nada para configurar.
 *
 * Fuso e expediente não moram na unidade: vêm do agente dela (`agentId`; vazio =
 * o agente principal da conta), no `ScheduleConfig` de sempre.
 */

export const PRIMARY_UNIT_NAME = "Unidade principal";

export type UnitSummary = {
  id: string;
  name: string;
  isPrimary: boolean;
  active: boolean;
  agentId: string | null;
  clinicorpBusinessId: string | null;
};

const UNIT_SELECT = { id: true, name: true, isPrimary: true, active: true, agentId: true, clinicorpBusinessId: true } as const;

/** A unidade principal da conta, criada se ainda não existir. */
export async function ensurePrimaryUnit(tenantId: string): Promise<UnitSummary> {
  const existing = await prisma.unit.findFirst({ where: { tenantId, isPrimary: true }, select: UNIT_SELECT, orderBy: { createdAt: "asc" } });
  if (existing) {
    await adoptLegacyRows(tenantId, existing.id);
    return existing;
  }
  return prisma.$transaction(async (tx) => {
    // Uma principal por conta: o Prisma não cria índice parcial com db push, então
    // a garantia é esta trava, que vale até o fim da transação.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fechai:unit-primary:${tenantId}`}))`;
    const again = await tx.unit.findFirst({ where: { tenantId, isPrimary: true }, select: UNIT_SELECT });
    const unit = again ?? await tx.unit.create({
      data: { tenantId, name: PRIMARY_UNIT_NAME, isPrimary: true },
      select: UNIT_SELECT,
    });
    await tx.whatsappInstance.updateMany({ where: { tenantId, unitId: null }, data: { unitId: unit.id } });
    return unit;
  });
}

/** Linhas de WhatsApp sem unidade (de antes, ou criadas por código antigo) vão para a principal. */
async function adoptLegacyRows(tenantId: string, primaryId: string): Promise<void> {
  const orphan = await prisma.whatsappInstance.count({ where: { tenantId, unitId: null } });
  if (orphan) await prisma.whatsappInstance.updateMany({ where: { tenantId, unitId: null }, data: { unitId: primaryId } });
}

/**
 * A unidade pedida, se for desta conta e estiver ativa; senão a principal.
 * Nunca devolve unidade de outra conta, venha o id de onde vier.
 */
export async function resolveUnitId(tenantId: string, unitId?: string | null): Promise<string> {
  if (unitId) {
    const unit = await prisma.unit.findFirst({ where: { id: unitId, tenantId, active: true }, select: { id: true } });
    if (unit) return unit.id;
  }
  return (await ensurePrimaryUnit(tenantId)).id;
}

export async function listUnits(tenantId: string, options: { includeInactive?: boolean } = {}): Promise<UnitSummary[]> {
  await ensurePrimaryUnit(tenantId);
  return prisma.unit.findMany({
    where: { tenantId, ...(options.includeInactive ? {} : { active: true }) },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: UNIT_SELECT,
  });
}

export type UnitInput = { name: string; agentId?: string | null; clinicorpBusinessId?: string | null };

export type UnitProblem = "name" | "agent" | "primary" | "not_found";

export const UNIT_PROBLEM_MESSAGES: Record<UnitProblem, string> = {
  name: "Dê um nome à unidade (até 80 caracteres).",
  agent: "Escolha um agente desta conta.",
  primary: "A unidade principal não pode ser desativada.",
  not_found: "Unidade não encontrada.",
};

async function cleanInput(tenantId: string, input: UnitInput): Promise<UnitInput | UnitProblem> {
  const name = input.name.trim();
  if (!name || name.length > 80) return "name";
  const agentId = input.agentId?.trim() || null;
  if (agentId) {
    const agent = await prisma.agent.findFirst({ where: { id: agentId, tenantId, archived: false }, select: { id: true } });
    if (!agent) return "agent";
  }
  const business = input.clinicorpBusinessId?.replace(/\D/g, "") || null;
  return { name, agentId, clinicorpBusinessId: business };
}

export async function createUnit(tenantId: string, input: UnitInput): Promise<{ ok: true; unit: UnitSummary } | { ok: false; problem: UnitProblem }> {
  await ensurePrimaryUnit(tenantId);
  const clean = await cleanInput(tenantId, input);
  if (typeof clean === "string") return { ok: false, problem: clean };
  const unit = await prisma.unit.create({ data: { tenantId, ...clean, name: clean.name }, select: UNIT_SELECT });
  return { ok: true, unit };
}

export async function updateUnit(tenantId: string, unitId: string, input: UnitInput): Promise<{ ok: true } | { ok: false; problem: UnitProblem }> {
  const clean = await cleanInput(tenantId, input);
  if (typeof clean === "string") return { ok: false, problem: clean };
  const updated = await prisma.unit.updateMany({ where: { id: unitId, tenantId }, data: { ...clean, name: clean.name } });
  return updated.count === 1 ? { ok: true } : { ok: false, problem: "not_found" };
}

/** Desativa uma unidade que não é a principal. Os números dela continuam onde estão. */
export async function setUnitActive(tenantId: string, unitId: string, active: boolean): Promise<{ ok: true } | { ok: false; problem: UnitProblem }> {
  const unit = await prisma.unit.findFirst({ where: { id: unitId, tenantId }, select: { isPrimary: true } });
  if (!unit) return { ok: false, problem: "not_found" };
  if (unit.isPrimary && !active) return { ok: false, problem: "primary" };
  await prisma.unit.updateMany({ where: { id: unitId, tenantId }, data: { active } });
  return { ok: true };
}

/** O agente que responde pelos números da unidade; `null` = o agente principal da conta. */
export async function unitAgentId(tenantId: string, unitId: string | null | undefined): Promise<string | null> {
  if (!unitId) return null;
  const unit = await prisma.unit.findFirst({
    where: { id: unitId, tenantId, active: true, agent: { archived: false } },
    select: { agentId: true },
  });
  return unit?.agentId ?? null;
}

/**
 * Unidades em que a pessoa atua (SEG-07). `null` = todas: Dono e Admin, ou
 * quem não tem unidade marcada (o comportamento de antes das unidades).
 */
export async function unitsOfMember(
  tenantId: string,
  userId: string,
  teamRole: string,
  db: Pick<Prisma.TransactionClient, "userUnit"> = prisma,
): Promise<string[] | null> {
  if (teamRole === "OWNER" || teamRole === "ADMIN") return null;
  const rows = await db.userUnit.findMany({ where: { tenantId, userId }, select: { unitId: true } });
  return rows.length ? rows.map((row) => row.unitId) : null;
}

/**
 * O recorte por unidade de uma tela (SEG-07): Conversas, Agenda e Relatórios.
 *
 * Quem atua só em algumas unidades nunca sai delas, venha o `?unidade=` que
 * vier. Dono, Admin e quem não tem unidade marcada escolhem uma unidade ou veem
 * todas. Sem escolha válida, vale o recorte da pessoa.
 */
export type UnitScope = {
  /** Unidades que a pessoa pode escolher na tela (ativas, a principal primeiro). */
  units: UnitSummary[];
  /** A unidade escolhida (`?unidade=`), quando é uma das acima. */
  selected: string | null;
  /** O recorte das consultas; `null` = a conta inteira. */
  ids: string[] | null;
  primaryId: string;
  /** A pessoa atua só em algumas unidades. */
  restricted: boolean;
};

export type UnitScopeIds = Pick<UnitScope, "ids" | "primaryId">;

/** Recorte das ações, independente do filtro escolhido na tela. */
export async function memberUnitScope(
  tenantId: string,
  member: { userId: string; teamRole: string },
): Promise<UnitScopeIds | null> {
  const ids = await unitsOfMember(tenantId, member.userId, member.teamRole);
  if (!ids) return null;
  const primary = await ensurePrimaryUnit(tenantId);
  return { ids, primaryId: primary.id };
}

export async function resolveUnitScope(
  tenantId: string,
  member: { userId: string; teamRole: string },
  requested?: string | null,
): Promise<UnitScope> {
  const [membership, active] = await Promise.all([
    unitsOfMember(tenantId, member.userId, member.teamRole),
    listUnits(tenantId),
  ]);
  const primaryId = active.find((unit) => unit.isPrimary)?.id ?? "";
  const units = membership ? active.filter((unit) => membership.includes(unit.id)) : active;
  const selected = requested && units.some((unit) => unit.id === requested) ? requested : null;
  return { units, selected, ids: selected ? [selected] : membership, primaryId, restricted: Boolean(membership) };
}

/**
 * Conversas das unidades do recorte. Conversa sem número registrado (de antes
 * das unidades, do site ou de teste) conta como da unidade principal.
 */
export function conversationWhereForUnits(scope: UnitScopeIds): Prisma.ConversationWhereInput {
  if (!scope.ids) return {};
  const primary = scope.ids.includes(scope.primaryId);
  return {
    OR: [
      { whatsappInstance: { unitId: { in: scope.ids } } },
      // Conversa do Instagram é da unidade da conta conectada.
      { instagramConnection: { unitId: { in: scope.ids } } },
      ...(primary ? [
        { whatsappInstanceId: null, instagramConnectionId: null },
        { whatsappInstance: { unitId: null } },
        { instagramConnection: { unitId: null } },
      ] : []),
    ],
  };
}

/** Consultas das unidades do recorte. Consulta sem unidade é da principal. */
export function appointmentWhereForUnits(scope: UnitScopeIds): Prisma.AppointmentWhereInput {
  if (!scope.ids) return {};
  return scope.ids.includes(scope.primaryId)
    ? { OR: [{ unitId: { in: scope.ids } }, { unitId: null }] }
    : { unitId: { in: scope.ids } };
}

/** Contatos das unidades do recorte, pela conversa. Contato sem conversa é da principal. */
export function leadWhereForUnits(scope: UnitScopeIds): Prisma.LeadWhereInput {
  if (!scope.ids) return {};
  const conversation = { is: conversationWhereForUnits(scope) };
  return scope.ids.includes(scope.primaryId)
    ? { OR: [{ conversation: { is: null } }, { conversation }] }
    : { conversation };
}

/**
 * Filtro de conversas pelas unidades da pessoa (SEG-07), sem escolha de tela:
 * é a trava das actions. `{}` = vê todas (e não custa consulta além do vínculo).
 */
export async function conversationUnitWhere(
  tenantId: string,
  member: { userId: string; teamRole: string },
): Promise<Prisma.ConversationWhereInput> {
  const scope = await memberUnitScope(tenantId, member);
  return scope ? conversationWhereForUnits(scope) : {};
}

/** O mesmo para consultas da agenda (trava das actions de `/agenda`). */
export async function appointmentUnitWhere(
  tenantId: string,
  member: { userId: string; teamRole: string },
): Promise<Prisma.AppointmentWhereInput> {
  const scope = await memberUnitScope(tenantId, member);
  return scope ? appointmentWhereForUnits(scope) : {};
}

/**
 * As clínicas do Clinicorp que a agenda do recorte lê: a de cada unidade
 * (`clinicorpBusinessId`) ou, sem ela, a da integração (`null`). Sem repetição.
 */
export function clinicorpBusinessesFor(scope: Pick<UnitScope, "ids">, units: UnitSummary[]): (string | null)[] {
  const inScope = scope.ids ? units.filter((unit) => scope.ids!.includes(unit.id)) : units;
  const businesses = new Set<string | null>(inScope.map((unit) => unit.clinicorpBusinessId ?? null));
  return [...businesses];
}

/**
 * Todas as clínicas do Clinicorp da conta, para quem varre a agenda inteira (o
 * lembrete das consultas marcadas direto lá): a da integração (`null`) e a de
 * cada unidade ativa que tem uma própria.
 */
export async function tenantClinicorpBusinesses(tenantId: string): Promise<(string | null)[]> {
  const units = await prisma.unit.findMany({
    where: { tenantId, active: true, clinicorpBusinessId: { not: null } },
    select: { clinicorpBusinessId: true },
  });
  return [null, ...new Set(units.map((unit) => unit.clinicorpBusinessId!))];
}

/**
 * A agenda de uma unidade para marcar horário (SEG-07): as consultas que
 * ocupam a cadeira dela e a clínica do Clinicorp que ela usa. Cada unidade é
 * uma clínica: uma consulta na Filial não bloqueia o mesmo horário na
 * principal. `undefined` = conta com uma unidade ativa só, a agenda inteira
 * como antes das unidades. Unidade ausente ou inativa cai na principal.
 */
export type AgendaUnit = {
  unitId: string;
  appointmentWhere: Prisma.AppointmentWhereInput;
  /** Clínica do Clinicorp da unidade; `null` = a da integração. */
  businessId: string | null;
};

export async function agendaUnit(tenantId: string, unitId: string | null | undefined): Promise<AgendaUnit | undefined> {
  const units = await prisma.unit.findMany({
    where: { tenantId, active: true },
    select: { id: true, isPrimary: true, clinicorpBusinessId: true },
  });
  if (units.length <= 1) return undefined;
  const target = (unitId ? units.find((unit) => unit.id === unitId) : undefined) ?? units.find((unit) => unit.isPrimary);
  if (!target) return undefined;
  return {
    unitId: target.id,
    appointmentWhere: target.isPrimary ? { OR: [{ unitId: target.id }, { unitId: null }] } : { unitId: target.id },
    businessId: target.clinicorpBusinessId,
  };
}

export async function setMemberUnits(tenantId: string, userId: string, unitIds: string[]): Promise<void> {
  const valid = unitIds.length
    ? (await prisma.unit.findMany({ where: { tenantId, id: { in: unitIds } }, select: { id: true } })).map((u) => u.id)
    : [];
  await prisma.$transaction([
    prisma.userUnit.deleteMany({ where: { tenantId, userId } }),
    ...(valid.length ? [prisma.userUnit.createMany({ data: valid.map((unitId) => ({ tenantId, userId, unitId })) })] : []),
  ]);
}
