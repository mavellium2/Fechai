import { alignAttendance, ensureAttendanceColumns } from "./attendance";
import { isInstagramPhone } from "@/modules/instagram/identity";
import type { Prisma } from "@prisma/client";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireCrmAccess } from "@/modules/crm/access";
import { applyCrmSearch, crmBoardWhere, listCrmUsers } from "@/modules/crm/board";
import { CRM_COLUMN_SIZE, readCrmFilters, readCrmSearches, validCrmId, type CrmSearchParams } from "@/modules/crm/board-filters";
import { pageAfterCursor } from "@/modules/crm/column-paging";
import { crmOriginLabel } from "@/modules/crm/lead-origin";
import { DEFAULT_PIPELINE_KEY } from "@/modules/crm/pipeline";
import { serviceSituation } from "@/modules/service-queue/situation";
import { ensureLeadOpportunities } from "./migration";
import { logProtectedFailure } from "@/lib/protected-log";

const WAITING = "aguardando";

function leadWhere(tenantId: string, params: CrmSearchParams, stageId: string): Prisma.LeadWhereInput {
  const filters = readCrmFilters(params);
  const searches = readCrmSearches(params);
  // A etapa filtrada é a do funil, não a do CRM atual.
  const base = applyCrmSearch(crmBoardWhere(tenantId, { ...filters, stages: [] }, searches.global), searches.columns[stageId] ?? "");
  // Aqui quem coloca no quadro é a oportunidade: contato importado, sem etapa no
  // CRM atual, aparece quando tem uma.
  delete base.stage;
  if (params.atendimento !== WAITING) return base;
  const previous = base.AND ? (Array.isArray(base.AND) ? base.AND : [base.AND]) : [];
  return { ...base, AND: [...previous, { conversation: { is: { tenantId, needsHuman: true, assignedUserId: null } } }] };
}

function cardSelect(tenantId: string) {
  return {
    id: true, stageId: true, title: true, interest: true, valueCents: true, stageChangedAt: true, lossReason: true,
    owner: { select: { name: true } },
    lead: {
      select: {
        id: true, name: true, phone: true, originChannel: true, adOrigin: { select: { tenantId: true } },
        leadTags: { where: { tenantId }, orderBy: { tag: { name: "asc" } }, take: 4, select: { tag: { select: { id: true, name: true } } } },
        conversation: {
          select: { id: true, needsHuman: true, agentPaused: true, assignedUserId: true, closedAt: true,
            handoffNotices: { where: { tenantId, status: "waiting" }, orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true } } },
        },
      },
    },
  } satisfies Prisma.OpportunitySelect;
}

function toCard(tenantId: string, userNames: Map<string, string>, row: Prisma.OpportunityGetPayload<{ select: ReturnType<typeof cardSelect> }>) {
  const { lead } = row;
  const digits = lead.phone.replace(/\D/g, "");
  const conversation = lead.conversation;
  const situation = conversation ? serviceSituation(conversation) : null;
  const attendant = conversation?.assignedUserId ? userNames.get(conversation.assignedUserId) ?? "Pessoa da equipe" : null;
  return {
    id: row.id, stageId: row.stageId, leadId: lead.id,
    name: lead.name?.trim() || "Contato sem nome",
    phone: isInstagramPhone(lead.phone) ? "Instagram" : digits.length >= 7 ? `•••• ${digits.slice(-4)}` : "Telefone oculto",
    title: row.title, interest: row.interest, valueCents: row.valueCents, lossReason: row.lossReason,
    origin: crmOriginLabel(lead.originChannel, lead.adOrigin?.tenantId === tenantId),
    tags: lead.leadTags.map(({ tag }) => tag),
    responsible: row.owner?.name?.trim() || attendant,
    stageSince: row.stageChangedAt.toISOString(),
    attendance: conversation && situation
      ? { conversationId: conversation.id, situation, attendant, waitingSince: situation === "waiting" ? conversation.handoffNotices[0]?.createdAt.toISOString() ?? null : null }
      : null,
  };
}

export type FunnelCard = ReturnType<typeof toCard>;

async function readColumn(tenantId: string, params: CrmSearchParams, stageId: string, userNames: Map<string, string>, cursor?: string) {
  const where: Prisma.OpportunityWhereInput = { tenantId, stageId, lead: leadWhere(tenantId, params, stageId) };
  const [total, rows] = await Promise.all([
    prisma.opportunity.count({ where }),
    prisma.opportunity.findMany({
      where, orderBy: [{ stageChangedAt: "desc" }, { id: "desc" }], take: cursor ? CRM_COLUMN_SIZE + 1 : CRM_COLUMN_SIZE,
      ...(cursor ? { cursor: { id: cursor } } : {}), select: cardSelect(tenantId),
    }),
  ]);
  const page = cursor ? pageAfterCursor(rows, cursor, CRM_COLUMN_SIZE)
    : { rows, cursor: rows.length === CRM_COLUMN_SIZE ? rows[rows.length - 1].id : null };
  return { total, cards: page.rows.map((row) => toCard(tenantId, userNames, row)), cursor: page.cursor };
}

export function listFunnels(tenantId: string) {
  return prisma.pipeline.findMany({
    where: { tenantId, kind: { not: null }, active: true },
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: {
      id: true, key: true, name: true,
      stages: { where: { tenantId, archivedAt: null }, orderBy: [{ position: "asc" }, { id: "asc" }],
        select: { id: true, name: true, color: true, outcome: true, systemKey: true } },
    },
  });
}

/** O quadro do funil escolhido (`?funil=`), com os filtros e buscas do CRM. */
export async function getFunnelBoard(params: CrmSearchParams) {
  const tenantId = await requireCrmAccess();
  const observedAt = Date.now();
  // Contato que entrou depois da migração ganha a primeira avaliação aqui.
  // Contas que já tinham o funil ganham as colunas de atendimento na primeira visita.
  if (await ensureAttendanceColumns(tenantId).catch(() => false)) await alignAttendance(tenantId).catch(() => 0);
  await ensureLeadOpportunities(tenantId).catch(() => logProtectedFailure("[funis] contatos novos sem oportunidade"));
  const funnels = await listFunnels(tenantId);
  const funnel = funnels.find(({ key }) => key === params.funil) ?? funnels[0];
  if (!funnel) notFound();
  const filters = readCrmFilters(params);
  const users = await listCrmUsers(tenantId);
  const userNames = new Map(users.map(({ id, name }) => [id, name]));
  const selected = filters.stages.filter((id) => funnel.stages.some((stage) => stage.id === id));
  const columns = await Promise.all(funnel.stages
    .filter((stage) => !selected.length || selected.includes(stage.id))
    .map(async (stage) => ({ ...stage, ...await readColumn(tenantId, params, stage.id, userNames) })));
  // O cadastro de contato continua entrando pela etapa "Novo" do CRM.
  const entry = await prisma.pipelineStage.findFirst({
    where: { tenantId, kind: "new", archivedAt: null, pipeline: { key: DEFAULT_PIPELINE_KEY } }, select: { id: true },
  });
  return { funnels, funnel, columns, filters, searches: readCrmSearches(params), users, observedAt,
    entryStageId: entry?.id ?? null, onlyWaiting: params.atendimento === WAITING };
}

export async function listFunnelCards({ tenantId, params, stageId, cursor }: { tenantId: string; params: CrmSearchParams; stageId: string; cursor: string }) {
  if (!validCrmId(stageId) || !validCrmId(cursor)) return { cards: [], cursor: null };
  const users = await listCrmUsers(tenantId);
  const { cards, cursor: next } = await readColumn(tenantId, params, stageId, new Map(users.map(({ id, name }) => [id, name])), cursor);
  return { cards, cursor: next };
}

/** Etapa mostrada na ficha de quem não tem primeira avaliação. */
export async function latestStageName(tenantId: string, leadId: string): Promise<string | undefined> {
  const opportunity = await prisma.opportunity.findFirst({
    where: { tenantId, leadId }, orderBy: [{ openedAt: "desc" }, { id: "desc" }], select: { stage: { select: { name: true } } },
  });
  return opportunity?.stage.name;
}

export async function funnelBoardEnabled(tenantId: string): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { funnelBoardEnabledAt: true } });
  return Boolean(tenant?.funnelBoardEnabledAt);
}

/** Funis com a contagem de cada etapa, para a tela de configuração. */
export function listFunnelStages(tenantId: string) {
  return prisma.pipeline.findMany({
    where: { tenantId, kind: { not: null }, active: true },
    orderBy: [{ position: "asc" }, { id: "asc" }],
    select: {
      key: true, name: true,
      stages: { where: { tenantId, archivedAt: null }, orderBy: [{ position: "asc" }, { id: "asc" }],
        select: { id: true, name: true, outcome: true, systemKey: true, _count: { select: { opportunities: true } } } },
    },
  });
}
