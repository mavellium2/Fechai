import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/modules/audit/log";
import { getCapability } from "@/modules/agent-assistant/catalog";
import { stateHash } from "./hash";
import type { Actor, AssistantService, Capability, CapabilityKey, ChangeStatus, ChangeView, Json, ServiceResult } from "./types";

/**
 * Propor, aplicar, desfazer e recusar mudanças do assistente.
 * A IA nunca grava: propor só cria a linha `AssistantChange`; quem muda o agente é
 * `capability.write`, chamado daqui pelo botão do dono. Toda consulta filtra por
 * `tenantId` e `agentId` do ator.
 */

const EXPIRES_MS = 30 * 60 * 1000;
const REQUEST_TEXT_MAX = 500;

type Row = {
  id: string;
  tenantId: string;
  agentId: string;
  userId: string;
  capabilityKey: string;
  before: unknown;
  after: unknown;
  baseHash: string;
  status: string;
  createdAt: Date;
  appliedAt: Date | null;
  undoneAt: Date | null;
  expiresAt: Date;
};

const fail = <T>(error: string): ServiceResult<T> => ({ ok: false, error });
const scope = (actor: Actor) => ({ tenantId: actor.tenantId, agentId: actor.agentId });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asCap = (key: string) => getCapability(key as CapabilityKey) as Capability<any> | undefined;

async function agentBelongs(actor: Actor): Promise<boolean> {
  const agent = await prisma.agent.findFirst({ where: { id: actor.agentId, tenantId: actor.tenantId }, select: { id: true } });
  return !!agent;
}

async function affectedAgents(row: Row, cap: Capability): Promise<string[]> {
  if (cap.scope !== "account" || !cap.impact) return [];
  try {
    return (await cap.impact(row.tenantId, row.before as Json, row.after as Json)).map((a) => a.name);
  } catch {
    return [];
  }
}

function handEditedPromptOf(before: Json): string | undefined {
  const value = before && typeof before === "object" && !Array.isArray(before) ? before.handEditedPrompt : undefined;
  return typeof value === "string" ? value : undefined;
}

async function toView(row: Row, cap: Capability): Promise<ChangeView> {
  const before = row.before as Json;
  const after = row.after as Json;
  const overwrite = cap.overwritesHandEdit?.(before, after) ?? null;
  return {
    id: row.id,
    agentId: row.agentId,
    capabilityKey: cap.key,
    status: row.status as ChangeStatus,
    summary: cap.summarize(before, after),
    before,
    after,
    screen: cap.screen(row.agentId),
    needsConfirmation: cap.sendsToContacts?.(before, after) === true || overwrite !== null,
    ...(overwrite ? { confirmationText: overwrite, handEditedPrompt: handEditedPromptOf(before) } : {}),
    scope: cap.scope ?? "agent",
    affectedAgents: await affectedAgents(row, cap),
    createdAt: row.createdAt,
    appliedAt: row.appliedAt,
    expiresAt: row.expiresAt,
  };
}

/** Troca de status só se ainda estiver no status anterior (corrida de dois cliques). */
async function transition(actor: Actor, id: string, from: ChangeStatus, data: Prisma.AssistantChangeUpdateManyMutationInput): Promise<boolean> {
  const res = await prisma.assistantChange.updateMany({ where: { id, ...scope(actor), status: from }, data });
  return res.count === 1;
}

async function load(actor: Actor, id: string): Promise<{ row: Row; cap: Capability } | null> {
  const row = (await prisma.assistantChange.findFirst({ where: { id, ...scope(actor) } })) as Row | null;
  const cap = row ? asCap(row.capabilityKey) : undefined;
  return row && cap ? { row, cap } : null;
}

async function reread(actor: Actor, id: string): Promise<ServiceResult<ChangeView>> {
  const found = await load(actor, id);
  return found ? { ok: true, value: await toView(found.row, found.cap) } : fail("Alteração não encontrada.");
}

export async function proposeChange(actor: Actor, key: CapabilityKey, params: unknown): Promise<ServiceResult<ChangeView>> {
  const cap = asCap(key);
  if (!cap) return fail("O Fechai ainda não faz isso.");
  if (!(await agentBelongs(actor))) return fail("Agente não encontrado.");
  const parsed = cap.schema.safeParse(params);
  if (!parsed.success) return fail("Não entendi os valores desse pedido. Pode reformular?");
  const blocked = cap.requires ? await cap.requires(actor.tenantId, actor.agentId) : null;
  if (blocked) return fail(blocked);

  const before = await cap.read(actor.tenantId, actor.agentId);
  const after = cap.preview(before, parsed.data);
  const baseHash = stateHash(before);
  if (stateHash(after) === baseHash) return fail("Isso já está assim no agente. Nada para mudar.");

  const row = (await prisma.assistantChange.create({
    data: {
      ...scope(actor),
      userId: actor.userId,
      capabilityKey: key,
      before: before as Prisma.InputJsonValue,
      after: after as Prisma.InputJsonValue,
      baseHash,
      status: "pending",
      expiresAt: new Date(Date.now() + EXPIRES_MS),
    },
  })) as Row;
  return { ok: true, value: await toView(row, cap) };
}

export async function applyChange(actor: Actor, changeId: string, opts?: { confirmed?: boolean }): Promise<ServiceResult<ChangeView>> {
  const found = await load(actor, changeId);
  if (!found) return fail("Alteração não encontrada.");
  const { row, cap } = found;
  if (row.status !== "pending") return fail("Esta proposta não está mais pendente.");
  if (row.expiresAt.getTime() <= Date.now()) {
    await transition(actor, changeId, "pending", { status: "expired" });
    return fail("A proposta expirou. Peça de novo.");
  }
  const blocked = cap.requires ? await cap.requires(actor.tenantId, actor.agentId) : null;
  if (blocked) return fail(blocked);

  const before = row.before as Json;
  const after = row.after as Json;
  if (cap.sendsToContacts?.(before, after) && !opts?.confirmed) {
    return fail("Esta mudança liga um envio automático aos contatos. Confirme para aplicar.");
  }
  const overwrite = cap.overwritesHandEdit?.(before, after);
  if (overwrite && !opts?.confirmed) {
    return fail("Esta mudança refaz um prompt editado à mão. Confira o texto atual e confirme para aplicar.");
  }
  const current = await cap.read(actor.tenantId, actor.agentId);
  if (stateHash(current) !== row.baseHash) {
    await transition(actor, changeId, "pending", { status: "stale" });
    return fail("O agente foi editado depois da proposta. Peça de novo para partir do valor atual.");
  }
  // Reserva a vez antes de gravar: o segundo clique perde aqui e não grava de novo.
  if (!(await transition(actor, changeId, "pending", { status: "applied", appliedAt: new Date() }))) {
    return fail("Esta proposta já foi tratada.");
  }
  try {
    await cap.write(actor, after);
  } catch {
    await transition(actor, changeId, "applied", { status: "pending", appliedAt: null });
    return fail("Não consegui aplicar a mudança. Tente de novo.");
  }
  await recordAudit({
    event: "agent.assistant_applied",
    tenantId: actor.tenantId,
    target: { type: "Agent", id: actor.agentId },
    before,
    after,
    meta: { changeId, capability: cap.key, via: "assistant" },
  });
  return reread(actor, changeId);
}

export async function undoChange(actor: Actor, changeId: string): Promise<ServiceResult<ChangeView>> {
  const found = await load(actor, changeId);
  if (!found) return fail("Alteração não encontrada.");
  const { row, cap } = found;
  if (row.status !== "applied") return fail("Só dá para desfazer uma mudança aplicada.");
  const before = row.before as Json;
  const after = row.after as Json;
  const current = await cap.read(actor.tenantId, actor.agentId);
  if (stateHash(current) !== stateHash(after)) {
    return fail("Alguém editou esta configuração depois da mudança. Desfazer agora apagaria essa edição; ajuste pela tela manual.");
  }
  if (!(await transition(actor, changeId, "applied", { status: "undone", undoneAt: new Date() }))) {
    return fail("Esta mudança já foi desfeita.");
  }
  try {
    await cap.write(actor, before);
  } catch {
    await transition(actor, changeId, "undone", { status: "applied", undoneAt: null });
    return fail("Não consegui desfazer a mudança. Tente de novo.");
  }
  await recordAudit({
    event: "agent.assistant_undone",
    tenantId: actor.tenantId,
    target: { type: "Agent", id: actor.agentId },
    before: after,
    after: before,
    meta: { changeId, capability: cap.key, via: "assistant" },
  });
  return reread(actor, changeId);
}

export async function rejectChange(actor: Actor, changeId: string): Promise<ServiceResult<ChangeView>> {
  const found = await load(actor, changeId);
  if (!found) return fail("Alteração não encontrada.");
  if (found.row.status !== "pending") return fail("Esta proposta não está mais pendente.");
  if (!(await transition(actor, changeId, "pending", { status: "rejected" }))) return fail("Esta proposta já foi tratada.");
  return reread(actor, changeId);
}

export async function getChange(actor: Actor, changeId: string): Promise<ChangeView | null> {
  const found = await load(actor, changeId);
  return found ? await toView(found.row, found.cap) : null;
}

export async function listChanges(actor: Actor, limit = 20): Promise<ChangeView[]> {
  const now = new Date();
  await prisma.assistantChange.updateMany({
    where: { ...scope(actor), status: "pending", expiresAt: { lte: now } },
    data: { status: "expired" },
  });
  const rows = (await prisma.assistantChange.findMany({
    where: scope(actor),
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  })) as Row[];
  const views: ChangeView[] = [];
  for (const row of rows) {
    const cap = asCap(row.capabilityKey);
    if (cap) views.push(await toView(row, cap));
  }
  return views;
}

export async function recordUnmetRequest(actor: Actor, text: string): Promise<void> {
  if (!(await agentBelongs(actor))) return;
  await prisma.assistantRequest.create({
    data: { ...scope(actor), userId: actor.userId, text: text.trim().slice(0, REQUEST_TEXT_MAX) },
  });
}

export const assistantService: AssistantService = {
  proposeChange,
  applyChange,
  undoChange,
  rejectChange,
  getChange,
  listChanges,
  recordUnmetRequest,
};
