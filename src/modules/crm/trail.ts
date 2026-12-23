import type { Prisma } from "@prisma/client";
import { isInstagramPhone } from "@/modules/instagram/identity";
import { prisma } from "@/lib/prisma";
import { eventDef, type AuditEvent } from "@/modules/audit/events";

/**
 * Trilha do CRM e do transbordo (CRM-11): quem fez, por onde, quando e quanto
 * tempo levou, na mesma `AuditLog` da auditoria, sempre com o **lead** como alvo
 * (`targetType: "Lead"`). É o que a linha do tempo do card e os indicadores
 * por pessoa leem.
 *
 * Escreve direto, sem a sessão (`modules/audit/log.ts` puxa o next-auth): os
 * eventos nascem também no webhook e no worker. O ator vem sempre explícito.
 * **Nunca lança**, e o meta só aceita ids, vias, tempos e rótulos: nada de
 * texto de mensagem nem telefone completo (`maskPhone`).
 */

export type CrmTrailEvent = Extract<AuditEvent, `crm.${string}` | `handoff.${string}`>;

export type TrailActor =
  /** Pessoa da equipe pelo painel. */
  | { kind: "user"; userId: string }
  /** O próprio Fechai: o agente, o worker, a devolução automática. */
  | { kind: "system" }
  /** Alguém no grupo de transbordo (CRM-08): a pessoa, ou o número mascarado. */
  | { kind: "group"; userId: string | null; phone?: string | null }
  /** Resposta pelo celular da clínica (CRM-09): o responsável, ou não identificado. */
  | { kind: "phone"; userId: string | null };

type MetaValue = string | number | boolean | null;

/** Só o final do número: o registro nunca guarda o telefone inteiro. */
export function maskPhone(phone: string | null | undefined): string | null {
  if (isInstagramPhone(phone)) return null;
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : null;
}

/** Segundos entre dois instantes (nunca negativo), para os tempos do meta. */
export function secondsBetween(from: Date | null | undefined, to: Date | null | undefined): number | null {
  if (!from || !to) return null;
  return Math.max(0, Math.round((+to - +from) / 1000));
}

const ROLE: Record<TrailActor["kind"], string> = { user: "OWNER", system: "SYSTEM", group: "GROUP", phone: "PHONE" };

/** Um canal legado sem unidade pertence à principal quando ela já existe. */
export async function auditUnitForChannel(tenantId: string, unitId: string | null | undefined): Promise<string | null> {
  if (unitId === undefined) return null;
  try {
    const unit = await prisma.unit.findFirst({
      where: { tenantId, ...(unitId === null ? { isPrimary: true } : { id: unitId }) },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    return unit?.id ?? null;
  } catch {
    return null;
  }
}

const trailConversationSelect = {
  tenantId: true,
  isTest: true,
  whatsappInstanceId: true,
  whatsappInstance: { select: { tenantId: true, unitId: true, unit: { select: { id: true, tenantId: true } } } },
} as const;

/** Se o vínculo explícito for inconsistente, o evento fica sem unidade. */
async function trailUnitId(tenantId: string, leadId: string | null, conversationId: MetaValue | undefined) {
  const hasConversation = typeof conversationId === "string";
  if (!leadId && !hasConversation) return null;
  const lead = await prisma.lead.findFirst({
    where: {
      tenantId, isTest: false,
      ...(leadId && { id: leadId }),
      ...(hasConversation && { conversation: { is: { id: conversationId, tenantId, isTest: false } } }),
    },
    select: { conversation: { select: trailConversationSelect } },
  });
  if (!lead) return null;
  const { conversation } = lead;
  if (!conversation) return hasConversation ? null : auditUnitForChannel(tenantId, null);
  if (conversation.tenantId !== tenantId || conversation.isTest) return null;
  if (conversation.whatsappInstanceId === null) return auditUnitForChannel(tenantId, null);
  const instance = conversation.whatsappInstance;
  if (instance?.tenantId !== tenantId) return null;
  if (instance.unitId === null) return auditUnitForChannel(tenantId, null);
  return instance.unit?.tenantId === tenantId ? instance.unit.id : null;
}

type TrailInput = {
  tenantId: string;
  event: CrmTrailEvent;
  actor: TrailActor;
  leadId: string | null;
  meta: Record<string, MetaValue>;
  at?: Date;
};

export async function recordCrmTrail(input: TrailInput): Promise<void> {
  await writeTrail(input);
}

/** A linha da ficha também reserva o aviso antes do envio, mesmo com dois workers. */
export async function recordUnansweredReminder(input: {
  tenantId: string; leadId: string; conversationId: string; noticeId: string; hours: number; at: Date;
}) {
  const { tenantId, leadId, conversationId, noticeId, hours, at } = input;
  const id = `unanswered-reminder:${noticeId}`;
  if (await prisma.auditLog.findFirst({ where: { tenantId, id }, select: { id: true } }).catch(() => null)) return false;
  return writeTrail({
    tenantId, leadId, event: "handoff.sla_alerted", actor: { kind: "system" }, at,
    meta: { level: "unanswered", conversationId, noticeId, hours },
  }, id);
}

async function writeTrail(input: TrailInput, id?: string): Promise<boolean> {
  try {
    const def = eventDef(input.event);
    if (!def) return false;
    const { actor } = input;
    const userId = actor.kind === "system" ? null : actor.userId;
    const [user, tenant, unitId] = await Promise.all([
      userId ? prisma.user.findFirst({ where: { id: userId, tenantId: input.tenantId }, select: { id: true, email: true, role: true } }) : null,
      prisma.tenant.findUnique({ where: { id: input.tenantId }, select: { name: true } }),
      trailUnitId(input.tenantId, input.leadId, input.meta.conversationId).catch(() => null),
    ]);
    const meta: Record<string, MetaValue> = { ...input.meta };
    delete meta.unitId;
    if (unitId) meta.unitId = unitId;
    if (actor.kind === "group" && !user) meta.actorPhone = maskPhone(actor.phone);
    const data = {
      tenantId: input.tenantId,
      tenantName: tenant?.name ?? null,
      actorId: user?.id ?? null,
      actorEmail: user?.email ?? null,
      actorRole: actor.kind === "user" ? user?.role ?? ROLE.user : ROLE[actor.kind],
      event: input.event,
      kind: def.kind,
      targetType: "Lead",
      targetId: input.leadId,
      meta: meta as Prisma.InputJsonObject,
      ...(input.at ? { createdAt: input.at } : {}),
    };
    if (id) {
      const saved = await prisma.auditLog.createMany({ data: [{ ...data, id }], skipDuplicates: true });
      return saved.count === 1;
    }
    await prisma.auditLog.create({ data });
    return true;
  } catch {
    console.error("[crm] evento da trilha não gravado", input.event);
    return false;
  }
}

/** O lead da conversa, para os pontos que só conhecem a conversa. */
export async function leadOfConversation(tenantId: string, conversationId: string): Promise<string | null> {
  const conversation = await prisma.conversation.findFirst({ where: { id: conversationId, tenantId }, select: { leadId: true } }).catch(() => null);
  return conversation?.leadId ?? null;
}
