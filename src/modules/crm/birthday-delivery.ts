import { prisma } from "@/lib/prisma";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { broadcastPhoneVariants, normalizeBroadcastPhone } from "@/modules/broadcasts/phone";
import { isBroadcastSimulation } from "@/modules/broadcasts/simulation";
import { renderBroadcast, templatesStillApproved, type BroadcastTemplate } from "@/modules/broadcasts/template";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { parseWhatsappInboundProof } from "@/modules/whatsapp/inbound-proof";
import { WHATSAPP_PROVIDER_SELECT, getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import type { Prisma } from "@prisma/client";
import { birthdayMetaParameters, renderBirthdayReminder, type BirthdayReminderConfig } from "./birthday-config";

const conversationSelect = {
  id: true,
  agentId: true,
  followUpReason: true,
  lastInboundAt: true,
  whatsappInboundAt: true,
  whatsappInbound: true,
  whatsappInstanceId: true,
  whatsappProvider: true,
} as const;

type ContactConversation = Prisma.ConversationGetPayload<{ select: typeof conversationSelect }>;
export type BirthdayContact = {
  leadId: string;
  phone: string;
  name: string | null;
  conversation: ContactConversation | null;
  hasWhatsappHistory: boolean;
};

/** O telefone alternativo precisa identificar o mesmo celular também na direção inversa. */
export function birthdayPhoneVariants(phone: string): string[] {
  return broadcastPhoneVariants(phone).filter((alias) => broadcastPhoneVariants(alias).includes(phone));
}

/** Inclui os dois formatos do mesmo número ao procurar conversa e pedidos de parar. */
export async function loadBirthdayContact(tenantId: string, lead: { id: string; phone: string }): Promise<BirthdayContact | null> {
  const phone = normalizeBroadcastPhone(lead.phone);
  if (!phone) return null;
  const [blocked, contacts] = await Promise.all([
    prisma.whatsappBlockedNumber.findUnique({
      where: { tenantId_phone: { tenantId, phone: canonicalPhone(phone) } },
      select: { id: true },
    }),
    prisma.lead.findMany({
      where: {
        tenantId, isTest: false, phone: { in: birthdayPhoneVariants(phone) },
        tenant: { status: "active", crmEnabled: true },
        OR: [{ conversation: null }, { conversation: { tenantId, isTest: false } }],
      },
      select: { id: true, phone: true, name: true, originChannel: true, optOutAt: true, conversation: { select: conversationSelect } },
    }),
  ]);
  if (blocked || contacts.some((other) => other.optOutAt || other.conversation?.followUpReason === "stop")) return null;
  const current = contacts.find((other) => other.id === lead.id);
  if (!current) return null;

  // Uma conversa já marcada no WhatsApp conserva o canal mesmo com o número fora do ar.
  const established = contacts.filter(({ conversation }) => conversation?.whatsappProvider || conversation?.whatsappInstanceId || conversation?.whatsappInboundAt)
    .sort((a, b) => {
      const recency = (conversation: ContactConversation | null) => +(conversation?.whatsappInboundAt ?? conversation?.lastInboundAt ?? 0);
      return recency(b.conversation) - recency(a.conversation) || a.id.localeCompare(b.id);
    });
  const known = established[0];
  const hasWhatsappHistory = Boolean(known || contacts.some(({ originChannel, conversation }) =>
    originChannel === "whatsapp_qr" || originChannel === "whatsapp_meta" ||
    (originChannel !== "widget" && originChannel !== "instagram" && conversation?.lastInboundAt),
  ));
  return {
    leadId: known?.id ?? current.id,
    phone: normalizeBroadcastPhone(known?.phone ?? phone) ?? phone,
    name: current.name,
    conversation: known?.conversation ?? current.conversation,
    hasWhatsappHistory,
  };
}

type BirthdayConnection = NonNullable<Awaited<ReturnType<typeof getBroadcastConnection>>>;

/** O primeiro contato sai pela unidade principal, incluindo a linha anterior à adoção de unidades. */
export async function getBirthdayPrimaryMetaConnection(tenantId: string): Promise<BirthdayConnection | null> {
  if (isBroadcastSimulation()) return getBroadcastConnection(tenantId);
  const instance = await prisma.whatsappInstance.findFirst({
    where: { tenantId, provider: "meta", OR: [{ unit: { tenantId, isPrimary: true, active: true } }, { unitId: null }] },
    orderBy: [{ unitId: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    select: { id: true, externalId: true, metaPhoneNumberId: true },
  });
  const phoneNumberId = instance?.metaPhoneNumberId ?? instance?.externalId;
  if (!instance || !phoneNumberId) return null;
  const connection = await getBroadcastConnection(tenantId, phoneNumberId);
  return connection?.instanceId === instance.id ? connection : null;
}

/** Só dura uma varredura, com uma consulta ao catálogo de cada remetente. */
export type BirthdayTemplateCache = Map<string, Promise<BroadcastTemplate[]>>;

export type BirthdayDelivery = {
  provider: "evolution" | "meta";
  instanceId: string | null;
  externalId: string;
  content: string;
  leadId: string;
  conversationId: string | null;
  phone: string;
  send: () => Promise<string | null>;
};

export async function prepareBirthdayDelivery(
  tenantId: string,
  contact: BirthdayContact,
  config: BirthdayReminderConfig,
  approvedTemplates: BirthdayTemplateCache,
): Promise<BirthdayDelivery | null> {
  if (!config.enabled) return null;
  const { conversation } = contact;
  const proof = conversation?.whatsappInboundAt ? parseWhatsappInboundProof(conversation.whatsappInbound) : null;
  if (conversation?.whatsappInboundAt && (!proof || !birthdayPhoneVariants(contact.phone).includes(proof.sender))) return null;
  if (proof && conversation?.whatsappProvider && proof.provider !== conversation.whatsappProvider) return null;
  const route = proof?.provider ?? conversation?.whatsappProvider;
  const recipient = { leadId: contact.leadId, conversationId: conversation?.id ?? null, phone: proof?.sender ?? contact.phone };

  if (route === "evolution") {
    if (!proof?.receiver || !conversation?.whatsappInboundAt) return null;
    const instance = await prisma.whatsappInstance.findFirst({
      where: {
        tenantId, provider: "evolution", externalId: proof.externalId, status: "connected", agentReplies: true,
        id: conversation.whatsappInstanceId ?? undefined,
        tenant: { status: "active", crmEnabled: true, evolutionWhatsappEnabled: true },
        OR: [{ unitId: null }, { unit: { tenantId, active: true } }],
      },
      select: { id: true, ...WHATSAPP_PROVIDER_SELECT },
    });
    if (!instance) return null;
    const provider = getWhatsAppProviderForInstance(instance);
    const externalId = proof.externalId;
    // O nome da instância pode continuar igual depois de parear outro aparelho.
    if (!provider.isConfigured() || await provider.getConnectedPhone?.(externalId) !== proof.receiver) return null;
    const content = renderBirthdayReminder(config.text, contact.name, config.discount);
    if (!content) return null;
    return { ...recipient, provider: "evolution", instanceId: instance.id, externalId, content,
      send: () => provider.sendMessage(externalId, recipient.phone, content) };
  }

  const template = config.metaTemplate;
  if (!template || !config.metaConsentConfirmed) return null;
  const parameters = birthdayMetaParameters(template, contact.name, config.discount, config.metaParameters);
  if (!parameters) return null;
  const connection = contact.hasWhatsappHistory
    ? route === "meta" ? await getTrackedMetaConnection(tenantId, conversation?.whatsappInstanceId, proof?.externalId) : null
    : await getBirthdayPrimaryMetaConnection(tenantId);
  if (!connection) return null;

  const cacheKey = `${tenantId}:${connection.phoneNumberId}`;
  let approved = approvedTemplates.get(cacheKey);
  if (!approved) {
    approved = connection.provider.listBroadcastTemplates().catch(() => []);
    approvedTemplates.set(cacheKey, approved);
  }
  if (!templatesStillApproved([template], await approved)) return null;
  const content = renderBroadcast(template, parameters);
  if (!content || content.length > 4096) return null;
  return { ...recipient, provider: "meta", instanceId: connection.instanceId ?? null, externalId: connection.phoneNumberId, content,
    send: () => connection.provider.sendBroadcastTemplate(recipient.phone, template, parameters) };
}

async function getTrackedMetaConnection(tenantId: string, instanceId?: string | null, proofPhoneNumberId?: string) {
  if (!instanceId && !proofPhoneNumberId) return null;
  const instance = await prisma.whatsappInstance.findFirst({
    where: {
      tenantId, id: instanceId ?? undefined, provider: "meta", status: "connected",
      AND: [
        { OR: [{ unitId: null }, { unit: { tenantId, active: true } }] },
        ...(proofPhoneNumberId ? [{ OR: [{ metaPhoneNumberId: proofPhoneNumberId }, { metaPhoneNumberId: null, externalId: proofPhoneNumberId }] }] : []),
      ],
    },
    select: { id: true, metaPhoneNumberId: true, externalId: true },
  });
  const phoneNumberId = instance?.metaPhoneNumberId ?? instance?.externalId;
  if (!instance || !phoneNumberId) return null;
  const connection = await getBroadcastConnection(tenantId, phoneNumberId);
  return connection?.instanceId === instance.id ? connection : null;
}
