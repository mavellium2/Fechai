import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireSuperadmin } from "@/lib/session";
import { tryRecordAudit } from "@/modules/audit/log";
import { currentSupportAccess } from "./support-access";
import { hasSupportConversationAccess } from "./support-conversation-access";

const CONVERSATIONS_PER_PAGE = 25;
const MESSAGES_PER_PAGE = 40;
const SURVEY_AUDIO_LIMIT = 10;
const ID_PATTERN = /^[a-z0-9_-]{1,100}$/i;
const MESSAGE_ROLES = ["user", "assistant"];

export const supportConversationsPath = "/admin/suporte/conversas";

export function isSupportConversationId(value: string): boolean {
  return ID_PATTERN.test(value);
}

export async function getSupportConversationReader() {
  const { user } = await requireSuperadmin({ allowSupport: true });
  const access = await currentSupportAccess(user.id);
  if (!access || !(await hasSupportConversationAccess(access))) return null;
  return { access, actor: { id: user.id, email: user.email ?? null, role: "SUPERADMIN" } };
}

export type SupportConversationReader = NonNullable<Awaited<ReturnType<typeof getSupportConversationReader>>>;

type PageCursor = { date: Date; id: string };
export type SupportCursorParams = { antes?: string | string[]; id?: string | string[] };

export function readSupportConversationCursor({ antes, id }: SupportCursorParams): PageCursor | null {
  if (typeof antes !== "string" || typeof id !== "string" || !ID_PATTERN.test(id)) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(antes)) return null;
  const date = new Date(antes);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== antes) return null;
  return { date, id };
}

export function supportConversationPageLink(path: string, cursor: PageCursor) {
  return `${path}?${new URLSearchParams({ antes: cursor.date.toISOString(), id: cursor.id })}`;
}

function conversationWhere(tenantId: string): Prisma.ConversationWhereInput {
  return { tenantId, isTest: false, tenant: { status: "active" }, lead: { tenantId, isTest: false } };
}

/** Reconfere o prazo e a permissão da clínica se a leitura demorou ou a aprovação foi revogada. */
async function authorizeSupportRead(
  reader: SupportConversationReader,
  event: "admin.support_conversation_list_viewed" | "admin.support_conversation_viewed" | "admin.support_audio_viewed",
  target: { id: string; type: string },
  extra: { conversationId?: string } = {},
) {
  const { access, actor } = reader;
  const current = await currentSupportAccess(actor.id);
  if (!current || current.accessId !== access.accessId || !(await hasSupportConversationAccess(current))) return false;
  return tryRecordAudit({
    event, target, actor, tenantId: access.tenantId,
    meta: { accessId: access.accessId, ticket: access.ticket, ...extra },
  });
}

function page<T extends { id: string }>(rows: T[], limit: number, getDate: (row: T) => Date) {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, older: last && rows.length > limit ? { date: getDate(last), id: last.id } : null };
}

export async function listSupportConversations(reader: SupportConversationReader, cursor: PageCursor | null) {
  const { tenantId, accessId } = reader.access;
  const rows = await prisma.conversation.findMany({
    where: {
      ...conversationWhere(tenantId),
      ...(cursor && { OR: [{ updatedAt: { lt: cursor.date } }, { updatedAt: cursor.date, id: { lt: cursor.id } }] }),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: CONVERSATIONS_PER_PAGE + 1,
    select: { id: true, updatedAt: true, lead: { select: { name: true } } },
  });

  if (!(await authorizeSupportRead(reader, "admin.support_conversation_list_viewed", { id: accessId, type: "SupportAccess" }))) return null;
  return page(rows, CONVERSATIONS_PER_PAGE, (row) => row.updatedAt);
}

export async function readSupportConversation(reader: SupportConversationReader, conversationId: string, cursor: PageCursor | null) {
  if (!isSupportConversationId(conversationId)) return null;
  const { tenantId } = reader.access;
  const conversation = { ...conversationWhere(tenantId), id: conversationId };
  const entry = await prisma.conversation.findFirst({
    where: conversation, select: { id: true, lead: { select: { name: true } } },
  });
  if (!entry) return null;

  const [messages, surveys] = await Promise.all([
    prisma.message.findMany({
      where: {
        conversation, role: { in: MESSAGE_ROLES },
        ...(cursor && { OR: [{ createdAt: { lt: cursor.date } }, { createdAt: cursor.date, id: { lt: cursor.id } }] }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MESSAGES_PER_PAGE + 1,
      select: { id: true, role: true, content: true, createdAt: true, audioUrl: true },
    }),
    cursor ? [] : prisma.satisfactionSurvey.findMany({
      where: { tenantId, conversation, isTest: false, commentAudioUrl: { not: null } },
      orderBy: [{ commentAt: "desc" }, { id: "desc" }],
      take: SURVEY_AUDIO_LIMIT,
      select: { id: true, commentAt: true, sentAt: true },
    }),
  ]);

  if (!(await authorizeSupportRead(reader, "admin.support_conversation_viewed", { id: conversationId, type: "Conversation" }))) return null;
  return {
    entry,
    messages: page(messages.map(({ audioUrl, ...message }) => ({ ...message, hasAudio: Boolean(audioUrl) })), MESSAGES_PER_PAGE, (row) => row.createdAt),
    surveys,
  };
}

export async function readSupportAudioReference(reader: SupportConversationReader, conversationId: string, kind: "message" | "survey", id: string) {
  const { tenantId } = reader.access;
  const conversation = { ...conversationWhere(tenantId), id: conversationId };
  const result = kind === "message"
    ? await prisma.message.findFirst({ where: { id, conversation, role: { in: MESSAGE_ROLES } }, select: { audioUrl: true } })
    : await prisma.satisfactionSurvey.findFirst({
        where: { id, tenantId, conversation, isTest: false }, select: { commentAudioUrl: true },
      });
  const reference = result && ("audioUrl" in result ? result.audioUrl : result.commentAudioUrl);
  if (!reference) return null;

  const type = kind === "message" ? "Message" : "SatisfactionSurvey";
  if (!(await authorizeSupportRead(reader, "admin.support_audio_viewed", { id, type }, { conversationId }))) return null;
  return reference;
}
