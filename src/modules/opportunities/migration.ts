import type { LossReason, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { realBoardLeads } from "@/modules/crm/lead-scope";
import { lossLabel } from "@/modules/lead-insights/categories";
import { DENTAL_FUNNELS, ensureDefaultFunnels, funnelsForNiche } from "./funnels";
import { keepsFinerColumn, lossReasonFor, missedLastVisit, outsideProfile, stageNameKey, targetColumn } from "./migration-map";

/**
 * Leva o CRM atual para o funil "Primeira avaliação": uma oportunidade por
 * lead do quadro. Não muda lead, etapa, conversa nem relatório, então desfazer
 * é apagar o que ela criou. Enquanto o CRM atual for o usado, rodar de novo
 * realinha as oportunidades migradas com o quadro.
 */

/** Marca das oportunidades criadas aqui; com o lead, impede duas por contato. */
export const MIGRATION_PROVIDER = "crm";
const FIRST_VISIT = DENTAL_FUNNELS[0];
const EXTRA_PREFIX = "legacy:";
const CHUNK = 500;

export type MigrationUnavailable = "not_found" | "crm_disabled" | "niche" | "board_enabled";

export type MigrationRow = { from: string; to: string; count: number; extraColumn: boolean };

export type MigrationPreview = {
  migratedAt: Date | null;
  total: number;
  rows: MigrationRow[];
  /** Fora do perfil: não viram oportunidade. */
  skipped: number;
  create: number;
  update: number;
  remove: number;
};

type Target = {
  leadId: string;
  /** Coluna padrão; null quando é uma coluna extra, identificada pela etapa antiga. */
  column: string;
  extra: { name: string; color: string } | null;
  fromName: string;
  title: string;
  lossReason: LossReason | null;
  lossNote: string | null;
  openedAt: Date;
  closedAt: Date | null;
  stageChangedAt: Date;
};

type Db = Prisma.TransactionClient;

async function available(db: Db, tenantId: string): Promise<{ migratedAt: Date | null; boardEnabled: boolean } | MigrationUnavailable> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { crmEnabled: true, status: true, funnelsMigratedAt: true, funnelBoardEnabledAt: true, profile: { select: { niche: true } } },
  });
  if (!tenant) return "not_found";
  if (!tenant.crmEnabled || tenant.status !== "active") return "crm_disabled";
  if (!funnelsForNiche(tenant.profile?.niche).length) return "niche";
  return { migratedAt: tenant.funnelsMigratedAt, boardEnabled: Boolean(tenant.funnelBoardEnabledAt) };
}

/** O destino de cada lead do quadro, sem gravar nada. */
export async function readTargets(db: Db, tenantId: string, now: Date, leadIds?: string[]): Promise<{ targets: Target[]; skipped: number }> {
  const leads = await db.lead.findMany({
    where: { ...realBoardLeads(tenantId), ...(leadIds ? { id: { in: leadIds } } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true, createdAt: true, updatedAt: true, disqualifiedAt: true,
      stage: { select: { id: true, kind: true, name: true, color: true } },
      conversation: { select: { insight: { select: { procedure: true, lossReasonKey: true, lossReasonText: true } } } },
      transitions: { where: { tenantId, dimension: "stage" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1, select: { createdAt: true } },
    },
  });
  const idsOf = (kind: string) => leads.filter((lead) => lead.stage?.kind === kind).map((lead) => lead.id);
  const [visits, losses, funnel] = await Promise.all([
    db.appointment.findMany({
      where: { tenantId, leadId: { in: idsOf("scheduled") } },
      select: { leadId: true, status: true, attendance: true, startsAt: true },
    }),
    db.leadTransition.findMany({
      where: { tenantId, dimension: "stage", leadId: { in: idsOf("lost") }, toStage: { kind: "lost" } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { leadId: true, reason: true, lossReasonLabel: true, lossReasonNote: true, createdAt: true },
    }),
    db.pipeline.findUnique({
      where: { tenantId_key: { tenantId, key: FIRST_VISIT.key } },
      select: { stages: { where: { tenantId, archivedAt: null }, select: { name: true, systemKey: true } } },
    }),
  ]);
  const visitsOf = new Map<string, typeof visits>();
  for (const visit of visits) {
    if (visit.leadId) visitsOf.set(visit.leadId, [...(visitsOf.get(visit.leadId) ?? []), visit]);
  }
  const lossOf = new Map<string, (typeof losses)[number]>();
  for (const loss of losses) if (!lossOf.has(loss.leadId)) lossOf.set(loss.leadId, loss);

  // Etapa personalizada com o nome de uma coluna (da conta ou padrão) cai nela.
  const byName = new Map<string, string>();
  for (const stage of [...FIRST_VISIT.stages, ...(funnel?.stages ?? [])]) {
    if (stage.systemKey && !stage.systemKey.startsWith(EXTRA_PREFIX)) byName.set(stageNameKey(stage.name), stage.systemKey);
  }

  byName.set(stageNameKey("Em conversa"), "with_ai");
  const targets: Target[] = [];
  let skipped = 0;
  for (const lead of leads) {
    const stage = lead.stage!;
    if (outsideProfile(stage.kind, Boolean(lead.disqualifiedAt))) { skipped++; continue; }
    const insight = lead.conversation?.insight;
    const matched = stage.kind
      ? targetColumn(stage.kind, missedLastVisit(visitsOf.get(lead.id) ?? [], now))
      : byName.get(stageNameKey(stage.name));
    const column = matched ?? `${EXTRA_PREFIX}${stage.id}`;
    const outcome = FIRST_VISIT.stages.find((item) => item.systemKey === column)?.outcome ?? "open";
    const loss = outcome === "lost" ? lossOf.get(lead.id) : undefined;
    const key = loss?.reason ?? insight?.lossReasonKey;
    const note = [loss?.lossReasonLabel ?? (key ? lossLabel(key) : null), loss?.lossReasonNote ?? insight?.lossReasonText]
      .filter(Boolean).join(" — ");
    targets.push({
      leadId: lead.id,
      column,
      extra: matched ? null : { name: stage.name, color: stage.color },
      fromName: stage.name,
      title: insight?.procedure?.trim().slice(0, 120) || FIRST_VISIT.name,
      lossReason: outcome === "lost" ? lossReasonFor(key) : null,
      lossNote: outcome === "lost" ? note || null : null,
      openedAt: lead.createdAt,
      closedAt: outcome === "open" ? null : loss?.createdAt ?? lead.updatedAt,
      stageChangedAt: lead.transitions[0]?.createdAt ?? lead.createdAt,
    });
  }
  return { targets, skipped };
}

const migrated = (tenantId: string) => ({ tenantId, externalProvider: MIGRATION_PROVIDER });

function readMigrated(db: Db, tenantId: string) {
  return db.opportunity.findMany({
    where: migrated(tenantId),
    select: { id: true, leadId: true, lossReason: true, lossNote: true, stage: { select: { systemKey: true } } },
  });
}

type Current = Awaited<ReturnType<typeof readMigrated>>[number];

const differs = (current: Current, target: Target) =>
  !keepsFinerColumn(current.stage.systemKey, target.column)
  && (current.stage.systemKey !== target.column || current.lossReason !== target.lossReason || current.lossNote !== target.lossNote);

function compare(targets: Target[], current: Current[]) {
  const byLead = new Map(current.map((row) => [row.leadId, row]));
  const wanted = new Set(targets.map((target) => target.leadId));
  return {
    create: targets.filter((target) => !byLead.has(target.leadId)),
    update: targets.flatMap((target) => {
      const row = byLead.get(target.leadId);
      return row && differs(row, target) ? [{ id: row.id, target }] : [];
    }),
    remove: current.filter((row) => !wanted.has(row.leadId)).map((row) => row.id),
  };
}

/** Simulação: a contagem por etapa e o que aplicar faria agora. Só lê. */
export async function previewFunnelMigration(tenantId: string, now = new Date()): Promise<MigrationPreview | MigrationUnavailable> {
  const state = await available(prisma, tenantId);
  if (typeof state === "string") return state;
  const [{ targets, skipped }, current] = await Promise.all([readTargets(prisma, tenantId, now), readMigrated(prisma, tenantId)]);
  const rows = new Map<string, MigrationRow>();
  for (const target of targets) {
    const to = target.extra?.name ?? FIRST_VISIT.stages.find((stage) => stage.systemKey === target.column)!.name;
    const key = JSON.stringify([target.fromName, target.column]);
    const row = rows.get(key) ?? { from: target.fromName, to, count: 0, extraColumn: Boolean(target.extra) };
    row.count++;
    rows.set(key, row);
  }
  const plan = compare(targets, current);
  const order = (row: MigrationRow) => {
    const index = FIRST_VISIT.stages.findIndex((stage) => stage.name === row.to);
    return index < 0 ? FIRST_VISIT.stages.length : index;
  };
  return {
    migratedAt: state.migratedAt,
    total: targets.length,
    rows: [...rows.values()].sort((a, b) => order(a) - order(b) || a.from.localeCompare(b.from, "pt-BR")),
    skipped,
    create: plan.create.length,
    update: plan.update.length,
    remove: plan.remove.length,
  };
}

/** Uma migração ou desfazer por conta de cada vez, sem segurar a entrada de leads. */
const lockMigration = (db: Db, tenantId: string) => db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fechai:funnel-migration:${tenantId}`}))`;

const TRANSACTION = { isolationLevel: "ReadCommitted", maxWait: 10_000, timeout: 120_000 } as const;

export type MigrationResult = { created: number; updated: number; removed: number; total: number; skipped: number };

export function applyFunnelMigration(tenantId: string, now = new Date()): Promise<MigrationResult | MigrationUnavailable> {
  return prisma.$transaction(async (db) => {
    await lockMigration(db, tenantId);
    const state = await available(db, tenantId);
    if (typeof state === "string") return state;
    // Com o quadro novo em uso, realinhar apagaria o que a clínica moveu.
    if (state.boardEnabled) return "board_enabled" as const;
    await ensureDefaultFunnels(db, tenantId);
    const { targets, skipped } = await readTargets(db, tenantId, now);
    const stageIds = await ensureColumns(db, tenantId, targets);
    const plan = compare(targets, await readMigrated(db, tenantId));
    await createFromTargets(db, tenantId, stageIds, plan.create);
    for (const { id, target } of plan.update) {
      await db.opportunity.update({ where: { id, tenantId }, data: stageData(stageIds, target) });
    }
    if (plan.remove.length) await db.opportunity.deleteMany({ where: { ...migrated(tenantId), id: { in: plan.remove } } });
    await db.tenant.update({ where: { id: tenantId }, data: { funnelsMigratedAt: state.migratedAt ?? now } });
    return { created: plan.create.length, updated: plan.update.length, removed: plan.remove.length, total: targets.length, skipped };
  }, TRANSACTION);
}

const stageData = (stageIds: Map<string, string>, target: Target) => ({
  stageId: stageIds.get(target.column)!, lossReason: target.lossReason, lossNote: target.lossNote,
  closedAt: target.closedAt, stageChangedAt: target.stageChangedAt,
});

async function createFromTargets(db: Db, tenantId: string, stageIds: Map<string, string>, targets: Target[]) {
  for (let start = 0; start < targets.length; start += CHUNK) {
    await db.opportunity.createMany({
      data: targets.slice(start, start + CHUNK).map((target) => ({
        ...stageData(stageIds, target), tenantId, leadId: target.leadId, title: target.title, openedAt: target.openedAt,
        source: "migration" as const, externalProvider: MIGRATION_PROVIDER, externalId: target.leadId,
      })),
    });
  }
}

/**
 * Garante a primeira avaliação dos leads que ainda não têm uma (contato novo
 * depois da migração). Sem `leadIds`, procura na conta toda.
 */
export async function ensureLeadOpportunities(tenantId: string, leadIds?: string[], now = new Date()): Promise<number> {
  const missing = await prisma.lead.findMany({
    where: {
      ...realBoardLeads(tenantId),
      ...(leadIds ? { id: { in: leadIds } } : {}),
      opportunities: { none: { tenantId, stage: { pipeline: { key: FIRST_VISIT.key } } } },
    },
    select: { id: true },
  });
  if (!missing.length) return 0;
  return prisma.$transaction(async (db) => {
    await lockMigration(db, tenantId);
    const still = await db.lead.findMany({
      where: { tenantId, id: { in: missing.map(({ id }) => id) }, opportunities: { none: { tenantId, stage: { pipeline: { key: FIRST_VISIT.key } } } } },
      select: { id: true },
    });
    if (!still.length) return 0;
    const { targets } = await readTargets(db, tenantId, now, still.map(({ id }) => id));
    if (!targets.length) return 0;
    await createFromTargets(db, tenantId, await ensureColumns(db, tenantId, targets), targets);
    return targets.length;
  }, TRANSACTION);
}

/** Liga ou desliga o quadro com funis. Ligar realinha antes com o CRM atual. */
export async function setFunnelBoard(tenantId: string, enabled: boolean): Promise<"changed" | "unchanged" | "not_migrated" | MigrationUnavailable> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { funnelsMigratedAt: true, funnelBoardEnabledAt: true } });
  if (!tenant) return "not_found";
  if (Boolean(tenant.funnelBoardEnabledAt) === enabled) return "unchanged";
  if (!enabled) {
    await prisma.tenant.update({ where: { id: tenantId }, data: { funnelBoardEnabledAt: null } });
    return "changed";
  }
  if (!tenant.funnelsMigratedAt) return "not_migrated";
  const applied = await applyFunnelMigration(tenantId);
  if (typeof applied === "string") return applied;
  await prisma.tenant.update({ where: { id: tenantId }, data: { funnelBoardEnabledAt: new Date() } });
  return "changed";
}

/** Ids das colunas do primeiro funil, criando as extras que faltarem no fim. */
async function ensureColumns(db: Db, tenantId: string, targets: Target[]): Promise<Map<string, string>> {
  const pipeline = await db.pipeline.findUniqueOrThrow({
    where: { tenantId_key: { tenantId, key: FIRST_VISIT.key } },
    select: { id: true, stages: { where: { tenantId }, select: { id: true, systemKey: true, position: true } } },
  });
  const ids = new Map(pipeline.stages.flatMap((stage) => (stage.systemKey ? [[stage.systemKey, stage.id] as const] : [])));
  let position = Math.max(-1, ...pipeline.stages.map((stage) => stage.position));
  for (const target of targets) {
    if (ids.has(target.column)) continue;
    if (!target.extra) throw new Error(`O funil não tem a coluna padrão ${target.column}.`);
    const stage = await db.pipelineStage.create({
      data: { tenantId, pipelineId: pipeline.id, systemKey: target.column, name: target.extra.name, color: target.extra.color, position: ++position },
      select: { id: true },
    });
    ids.set(target.column, stage.id);
  }
  return ids;
}

/**
 * Desfaz: apaga as oportunidades migradas e os funis que ficarem vazios. Um
 * funil com negócio criado de outro jeito é mantido.
 */
export function undoFunnelMigration(tenantId: string): Promise<{ removed: number } | "not_migrated" | "board_enabled"> {
  return prisma.$transaction(async (db) => {
    await lockMigration(db, tenantId);
    const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { funnelsMigratedAt: true, funnelBoardEnabledAt: true } });
    if (!tenant?.funnelsMigratedAt) return "not_migrated" as const;
    if (tenant.funnelBoardEnabledAt) return "board_enabled" as const;
    const { count } = await db.opportunity.deleteMany({ where: migrated(tenantId) });
    await db.pipeline.deleteMany({ where: { tenantId, kind: { not: null }, stages: { every: { opportunities: { none: {} } } } } });
    await db.tenant.update({ where: { id: tenantId }, data: { funnelsMigratedAt: null } });
    return { removed: count };
  }, TRANSACTION);
}
