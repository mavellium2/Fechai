import { prisma } from "@/lib/prisma";
import { crmReplyPaused, type crmWhatsappReplyTarget } from "./whatsapp-reply";
import { outsideMetaWindow } from "@/modules/scheduling/meta-reminder";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import { QrSendBlocked } from "@/modules/whatsapp/qr-limit";
import {
  channelProvider,
  isEvolutionEnabled,
  isReadyChannel,
  isWhatsappProviderName,
  listWhatsappChannels,
  pickWhatsappChannel,
  setConversationChannel,
  type WhatsappChannel,
} from "@/modules/whatsapp/instances";
import { isContactSuppressed } from "@/modules/whatsapp/contact-suppression";
import { parseWhatsappInboundProof } from "@/modules/whatsapp/inbound-proof";
import type { UnitScopeIds } from "@/modules/units/units";

type ReadyTarget = Extract<Awaited<ReturnType<typeof crmWhatsappReplyTarget>>, { status: "ready" }>;

export type ManualWhatsappDelivery =
  | { ok: true; externalId: string | null; unitId: string | null | undefined }
  | { ok: false; error: string };

type ManualWhatsappInput = {
  tenantId: string;
  conversationId: string;
  text: string;
  audio?: { buffer: Buffer; mime: string };
  crm?: { leadId: string; userId: string };
  contactScope?: UnitScopeIds;
  target: ReadyTarget | null;
  conversation: {
    id: string;
    whatsappProvider: string | null;
    whatsappInstanceId: string | null;
    lead?: { phone: string };
  };
};

/**
 * Por que não há por onde responder. Com as duas conexões, "o WhatsApp não está
 * conectado" seria mentira quando só a do contato caiu — e a pessoa precisa
 * saber QUAL reconectar, porque responder pelo outro número seria primeiro
 * contato para o paciente.
 */
function noChannelMessage(channels: readonly WhatsappChannel[], preferred: string | null): string {
  if (isWhatsappProviderName(preferred) && channels.some(isReadyChannel)) {
    return preferred === "meta"
      ? "Este contato fala pela API oficial da Meta, que está desconectada agora. Reconecte em Integrações para responder."
      : "Este contato fala pelo número do QR code, que está desconectado agora. Reconecte em Integrações para responder.";
  }
  return "O WhatsApp não está conectado. Conecte na tela WhatsApp antes de enviar.";
}

/** Conexões em que a resposta pode sair: as da unidade do contato, quando a conta tem unidades. */
async function candidateChannels(
  { tenantId, contactScope, target, conversation }: Pick<ManualWhatsappInput, "tenantId" | "contactScope" | "target" | "conversation">,
): Promise<WhatsappChannel[]> {
  const channels = target ? [] : await listWhatsappChannels(tenantId);
  if (!contactScope?.ids) return channels;
  const { ids, primaryId } = contactScope;
  return channels.filter((channel) => {
    const unitId = channel.unitId ?? primaryId;
    if (!ids.includes(unitId)) return false;
    return conversation.whatsappInstanceId ? channel.id === conversation.whatsappInstanceId : unitId === primaryId;
  });
}

type ManualSend = { ok: true; externalId: string | null } | { ok: false; error: string };

/** Confere o que pode impedir o envio e envia; o erro vira texto para a tela. */
async function sendThroughInstance(
  { tenantId, conversationId, text, audio, crm, target }: ManualWhatsappInput,
  instance: WhatsappChannel,
  externalId: string,
  toPhone: string,
): Promise<ManualSend> {
  try {
    if (await isContactSuppressed(prisma, tenantId, toPhone)) {
      return { ok: false, error: "O contato pediu para não receber mensagens." };
    }
    // Grava o key.id da mensagem que acabamos de enviar: o webhook reentrega
    // tudo que a instância manda como fromMe, e sem esse id a resposta
    // manual apareceria duas vezes no histórico.
    const provider = getWhatsAppProviderForInstance(instance);
    if (target?.proof.provider === "evolution" && await provider.getConnectedPhone?.(externalId) !== target.proof.receiver) {
      return { ok: false, error: "Aguarde o contato escrever para o número de WhatsApp conectado." };
    }
    if (target?.proof.provider === "meta" && outsideMetaWindow(target.at, new Date())) {
      return { ok: false, error: crmReplyPaused.window_closed };
    }
    const proof = target?.proof ?? (crm ? null : await prisma.conversation.findFirst({ where: { id: conversationId, tenantId, isTest: false }, select: { whatsappInbound: true } }).then(row => parseWhatsappInboundProof(row?.whatsappInbound ?? null)));
    const replying = proof?.externalId === externalId && proof.sender === toPhone && proof.provider === provider.name;
    const sender = replying && provider.reply ? provider.reply : provider;
    const sentId = audio
      ? await sender.sendAudio(externalId, toPhone, {
          base64: audio.buffer.toString("base64"),
          mime: audio.mime,
        })
      : await sender.sendMessage(externalId, toPhone, text);
    return { ok: true, externalId: sentId };
  } catch (error) {
    return { ok: false, error: sendFailureMessage(error, Boolean(crm), Boolean(audio)) };
  }
}

function sendFailureMessage(error: unknown, viaCrm: boolean, withAudio: boolean): string {
  if (error instanceof QrSendBlocked) return error.message;
  if (viaCrm) {
    console.error("[crm] não foi possível confirmar a resposta pelo WhatsApp");
    return "Não foi possível confirmar o envio. Confira a conversa antes de tentar novamente.";
  }
  console.error("[agent-engine] falha ao enviar mensagem manual");
  return withAudio
    ? "Não foi possível enviar o áudio pelo WhatsApp. Tente de novo."
    : "Não foi possível enviar pelo WhatsApp. Tente de novo.";
}

/** Entrega a resposta manual por WhatsApp, pelo número em que o contato escreveu. */
export async function deliverManualWhatsapp(input: ManualWhatsappInput): Promise<ManualWhatsappDelivery> {
  const { tenantId, contactScope, target, conversation } = input;
  // Sai pelo número em que o contato escreveu (ver `pickWhatsappChannel`).
  const channels = await candidateChannels(input);
  const instance = target?.channel ?? pickWhatsappChannel(channels, conversation.whatsappProvider, conversation.whatsappInstanceId);
  if (!instance?.externalId) {
    // "Reconecte em Integrações" seria enganoso: o QR foi desligado pelo admin
    // e a conta não consegue religá-lo sozinha.
    if (conversation.whatsappProvider !== "meta" && !(await isEvolutionEnabled(tenantId))) {
      return {
        ok: false,
        error: "O WhatsApp por QR code foi desativado pelo administrador para esta conta. Fale com o suporte.",
      };
    }
    return { ok: false, error: noChannelMessage(channels, conversation.whatsappProvider) };
  }
  const toPhone = target?.proof.sender ?? conversation.lead?.phone;
  if (!toPhone) return { ok: false, error: "Telefone do contato indisponível." };
  const sent = await sendThroughInstance(input, instance, instance.externalId, toPhone);
  if (!sent.ok) return sent;
  // Contato sem canal registrado (cadastrado à mão): o número por onde a
  // primeira mensagem saiu passa a ser o dele, e o follow-up segue por ali.
  await setConversationChannel(tenantId, conversation, channelProvider(instance), {
    onlyIfUnset: true,
    ...(contactScope && { instanceId: instance.id }),
  });
  return { ok: true, externalId: sent.externalId, unitId: instance.unitId };
}
