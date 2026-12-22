"use server";

import { whatsappEmailBlock } from "@/modules/auth/email-verification";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { ensurePrimaryUnit, resolveUnitId } from "@/modules/units/units";
import { teamLimitProblem } from "@/modules/billing/team-limits";
import { prisma } from "@/lib/prisma";
import { randomBytes } from "node:crypto";
import { getWhatsAppProvider, type WhatsAppProvider } from "@/modules/whatsapp";
import type { QrCause } from "@/modules/whatsapp/qr-disconnect";
import { MetaCloudProvider } from "@/modules/whatsapp/meta";
import { hasPendingCoexistence } from "@/modules/whatsapp/coexistence-sync";
import { getWhatsAppProviderForInstance, metaWebhookUrl, WHATSAPP_PROVIDER_SELECT } from "@/modules/whatsapp/meta-config";
import { isEvolutionEnabled, stampLegacyConversations } from "@/modules/whatsapp/instances";
import { encryptSecret, isEncryptionConfigured } from "@/lib/crypto";
import { recordAudit } from "@/modules/audit/log";
import { logProtectedFailure } from "@/lib/protected-log";
import { tenantCanUseMetaWhatsapp, META_WHATSAPP_NOT_ENABLED, EVOLUTION_WHATSAPP_NOT_ENABLED, instanceKey } from "./whatsapp-access";

type ConnectResult = {
  ok: boolean;
  status?: string;
  qrCode?: string;
  error?: string;
  /** Aviso que acompanha um resultado certo (ex.: o número tinha sido desconectado no celular). */
  notice?: string;
};

export type MetaConnectResult = ConnectResult & {
  webhookUrl?: string;
  verifyToken?: string;
  displayPhone?: string | null;
  warning?: string;
};

const metaWhatsappSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, "Informe o Phone Number ID numérico."),
  businessAccountId: z.string().trim().regex(/^\d{5,30}$/, "Informe o WABA ID numérico."),
  accessToken: z.string().trim().min(20, "Informe o token de acesso permanente."),
  appSecret: z.string().trim().min(16, "Informe o App Secret da aplicação Meta."),
});

/**
 * Salva, valida e ativa a WhatsApp Cloud API oficial para a conta. Não exige
 * desconectar a Evolution: os dois números atendem juntos, e o contato é
 * respondido pelo número em que escreveu (ver `modules/whatsapp/instances.ts`).
 */
export async function saveMetaWhatsapp(formData: FormData): Promise<MetaConnectResult> {
  const context = await requirePermission("integracoes:gerenciar");
  const { tenantId } = context;
  const unconfirmed = await whatsappEmailBlock(context);
  if (unconfirmed) return { ok: false, error: unconfirmed };
  const unitId = await resolveUnitId(tenantId, String(formData.get("unitId") ?? "") || null);
  if (!(await tenantCanUseMetaWhatsapp(tenantId))) {
    return { ok: false, error: META_WHATSAPP_NOT_ENABLED };
  }
  if (!isEncryptionConfigured()) {
    return {
      ok: false,
      error: "Falta a chave de criptografia no servidor. Configure ENCRYPTION_KEY antes de salvar credenciais.",
    };
  }

  const parsed = metaWhatsappSchema.safeParse({
    phoneNumberId: formData.get("phoneNumberId"),
    businessAccountId: formData.get("businessAccountId"),
    accessToken: formData.get("accessToken"),
    appSecret: formData.get("appSecret"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Credenciais inválidas." };
  }

  const { phoneNumberId, businessAccountId, accessToken, appSecret } = parsed.data;
  const current = await prisma.whatsappInstance.findUnique({
    where: instanceKey(tenantId, "meta", unitId),
  });
  if (hasPendingCoexistence(current?.metaCoexistenceSync, phoneNumberId)) {
    return { ok: false, error: "A conexão pelo WhatsApp Business ainda não foi concluída. Use o botão de conexão pela Meta para continuar." };
  }
  const provider = new MetaCloudProvider({ phoneNumberId, businessAccountId, accessToken });
  try {
    const profile = await provider.getPhoneProfile(phoneNumberId);
    const verifyToken = randomBytes(32).toString("base64url");
    let warning: string | undefined;
    try {
      await provider.ensureWebhook(phoneNumberId);
    } catch {
      logProtectedFailure("[whatsapp meta] não foi possível inscrever o app no WABA");
      warning =
        "As credenciais foram validadas, mas a inscrição automática no WABA falhou. " +
        "Confira se o token tem whatsapp_business_management e assine o campo messages no painel da Meta.";
    }

    const previous = current;
    // A segunda conexão da conta vai nascer: as conversas de antes ainda não
    // dizem por onde falaram, e a linha que já existe é a resposta certa.
    if (!previous) await stampLegacyConversations(tenantId);
    const row = await prisma.whatsappInstance.upsert({
      where: instanceKey(tenantId, "meta", unitId),
      create: {
        tenantId,
        unitId,
        provider: "meta",
        status: "connected",
        externalId: phoneNumberId,
        metaPhoneNumberId: phoneNumberId,
        metaBusinessAccountId: businessAccountId,
        metaDisplayPhone: profile.displayPhone,
        metaAccessTokenEncrypted: encryptSecret(accessToken),
        metaAppSecretEncrypted: encryptSecret(appSecret),
        metaVerifyTokenEncrypted: encryptSecret(verifyToken),
      },
      update: {
        status: "connected",
        externalId: phoneNumberId,
        metaPhoneNumberId: phoneNumberId,
        metaBusinessAccountId: businessAccountId,
        metaDisplayPhone: profile.displayPhone,
        metaAccessTokenEncrypted: encryptSecret(accessToken),
        metaAppSecretEncrypted: encryptSecret(appSecret),
        metaVerifyTokenEncrypted: encryptSecret(verifyToken),
      },
    });

    if (previous?.status !== "connected") {
      await recordAudit({
        event: "whatsapp.connected",
        target: { type: "WhatsappInstance", id: row.id, label: "WhatsApp oficial" },
        before: { status: previous?.status ?? "disconnected", provider: "meta" },
        after: { status: "connected", provider: "meta" },
      });
    }

    revalidatePath("/integracoes", "layout");
    revalidatePath("/inicio");
    return {
      ok: true,
      status: "connected",
      webhookUrl: metaWebhookUrl(tenantId),
      verifyToken,
      displayPhone: profile.displayPhone,
      warning,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Não foi possível validar a conta na Meta.",
    };
  }
}

/** Revalida credenciais Meta preservadas depois de um disconnect local. */
export async function reconnectMetaWhatsapp(requestedUnit?: string): Promise<MetaConnectResult> {
  const context = await requirePermission("integracoes:gerenciar");
  const { tenantId } = context;
  const unconfirmed = await whatsappEmailBlock(context);
  if (unconfirmed) return { ok: false, error: unconfirmed };
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  if (!(await tenantCanUseMetaWhatsapp(tenantId))) {
    return { ok: false, error: META_WHATSAPP_NOT_ENABLED };
  }
  const instance = await prisma.whatsappInstance.findUnique({
    where: instanceKey(tenantId, "meta", unitId),
    select: { id: true, status: true, metaDisplayPhone: true, metaCoexistenceSync: true, ...WHATSAPP_PROVIDER_SELECT },
  });
  if (!instance) {
    return { ok: false, error: "Configure primeiro a API oficial da Meta." };
  }
  if (hasPendingCoexistence(instance.metaCoexistenceSync, instance.metaPhoneNumberId ?? "")) {
    return { ok: false, error: "A conexão pelo WhatsApp Business ainda não foi concluída. Use o botão de conexão pela Meta para continuar." };
  }
  const provider = getWhatsAppProviderForInstance(instance);
  if (!provider.isConfigured() || !(provider instanceof MetaCloudProvider)) {
    return { ok: false, error: "As credenciais salvas não puderam ser lidas. Configure novamente." };
  }

  try {
    const profile = await provider.getPhoneProfile(instance.metaPhoneNumberId ?? undefined);
    await provider.ensureWebhook(instance.externalId ?? "").catch(() => {
      logProtectedFailure("[whatsapp meta] falha ao reinscrever WABA");
    });
    await prisma.whatsappInstance.update({
      where: instanceKey(tenantId, "meta", unitId),
      data: { status: "connected", externalId: instance.metaPhoneNumberId },
    });
    revalidatePath("/integracoes", "layout");
    revalidatePath("/inicio");
    return {
      ok: true,
      status: "connected",
      webhookUrl: metaWebhookUrl(tenantId),
      displayPhone: profile.displayPhone ?? instance.metaDisplayPhone,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Não foi possível reconectar com a Meta.",
    };
  }
}

/** Mensagens da conexão por QR: dizem o que houve e o que fazer, sem código de erro. */
const QR_UNREACHABLE =
  "Não consegui falar com o servidor do WhatsApp agora. Nada foi alterado no seu número. Tente de novo em alguns instantes.";
const QR_UNCONFIRMED =
  "Não consegui confirmar com o WhatsApp se o seu número ainda está conectado. Para não derrubar um atendimento em curso, não gerei código novo. Tente de novo em alguns instantes.";
const QR_NOTICE: Partial<Record<QrCause, string>> = {
  logout: "O WhatsApp tinha desconectado este número (o aparelho foi removido no celular ou a sessão expirou). Leia o código novo para conectar de novo.",
  banido: "O WhatsApp bloqueou a última sessão deste número. Antes de conectar de novo, confira no celular se o número está liberado.",
};

/** Espera antes de pedir de novo um código que não veio (Evolution encerrando a sessão no limite). */
const QR_RETRY_MS = 2_000;

/**
 * Pede o código e, se ele não vier, tenta mais uma vez. Sem código e sem
 * conexão é o momento em que a Evolution acabou de bater o limite de 30
 * códigos: ela encerra a sessão e zera o contador, e o pedido seguinte já
 * recebe código novo.
 */
async function qrWithRetry(provider: WhatsAppProvider, externalId: string) {
  const first = await provider.getQrCode(externalId);
  if (first.qrCode || first.status === "connected") return first;
  await new Promise((resolve) => setTimeout(resolve, QR_RETRY_MS));
  return provider.getQrCode(externalId);
}

/**
 * Gera o código QR. Regra que não pode quebrar: sessão ABERTA não é tocada
 * (nem logout, nem `/instance/connect`, que reinicia o socket). Para trocar de
 * número, desconecta-se o atual e conecta-se de novo; não há ação que derrube a
 * sessão aberta.
 *
 * Foi o que derrubou um número recém-conectado em 18/12/2026: um clique em
 * "Conectar" com a sessão aberta passou pelo logout e pelo `connect`, o
 * WhatsApp respondeu 401 e a conexão caiu.
 */
async function startQr(requestedUnit: string | undefined, slot = 0): Promise<ConnectResult> {
  const context = await requirePermission("integracoes:gerenciar");
  const { tenantId } = context;
  const unconfirmed = await whatsappEmailBlock(context);
  if (unconfirmed) return { ok: false, error: unconfirmed };
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const primary = await ensurePrimaryUnit(tenantId);
  if (!(await isEvolutionEnabled(tenantId))) {
    return { ok: false, error: EVOLUTION_WHATSAPP_NOT_ENABLED };
  }
  const provider = getWhatsAppProvider("evolution");

  if (!provider.isConfigured()) {
    return { ok: false, error: "A conexão por código QR não está disponível neste ambiente. Fale com o suporte da Mavellium." };
  }

  try {
    const existing = await prisma.whatsappInstance.findUnique({
      where: instanceKey(tenantId, "evolution", unitId, slot),
    });

    // Estado VIVO, não `existing.status`: aquele campo é a lembrança do dia da
    // conexão. Quando o provedor não responde, aí sim vale o banco — e na
    // dúvida a sessão é tratada como aberta, porque derrubar um atendimento
    // custa mais do que pedir para tentar de novo.
    const live = existing?.externalId
      ? ((await provider.getConnectionState?.(existing.externalId).catch(() => null)) ?? null)
      : null;
    const reachable = live?.reachable === true;
    const open = reachable ? live!.status === "connected" : existing?.status === "connected";

    if (existing?.externalId && open) {
      if (!reachable) return { ok: false, error: QR_UNCONFIRMED };
      if (existing.status !== "connected") {
        await prisma.whatsappInstance.update({ where: instanceKey(tenantId, "evolution", unitId, slot), data: { status: "connected" } });
        revalidatePath("/integracoes", "layout");
        revalidatePath("/inicio");
      }
      return { ok: true, status: "connected" };
    }

    // Sessão fechada não passa por logout: a Evolution recusa (400) e não há
    // o que limpar. Também NÃO se apaga a instância para "zerar" o contador
    // de códigos: apagar leva junto as mensagens, conversas e contatos que a
    // Evolution guarda (recuperação de histórico, origem do anúncio). O
    // contador zera sozinho: aos 30 códigos (`QRCODE_LIMIT`) a Evolution
    // encerra a sessão e o próximo pedido começa do zero (`QR_RETRY_MS`).
    // Logout só em "Conectar outro número", sobre a sessão aberta.
    let externalId = existing?.externalId ?? null;
    if (externalId && reachable && !live!.exists) {
      console.warn("[whatsapp] instância indisponível; recriando");
      externalId = null;
    }

    // SEG-22: número novo conta no limite do plano.
    if (!existing?.externalId) {
      const limit = await teamLimitProblem(tenantId, "whatsappNumbers");
      if (limit) return { ok: false, error: limit };
    }
    const res = externalId
      ? { externalId, ...(await qrWithRetry(provider, externalId)) }
      : await provider.createInstance(tenantId, { ...(unitId === primary.id ? {} : { unitKey: unitId }), ...(slot ? { slot } : {}) });

    // Reaponta o webhook a cada conexão, não só ao criar: instâncias criadas
    // antes desta correção ficaram penduradas no webhook global (sem o header
    // de segredo), e a URL pública do app pode ter mudado desde então. É barato
    // e idempotente. NÃO derruba a conexão se falhar: o número conectado é o
    // que o cliente veio buscar aqui; webhook quebrado é problema do próximo
    // passo, e o script `whatsapp:webhooks` conserta em lote.
    try {
      await provider.ensureWebhook(res.externalId);
    } catch {
      logProtectedFailure("[whatsapp] falha ao configurar webhook da instância");
    }

    // Conta que só tinha a Meta ganha a segunda conexão agora: as conversas de
    // antes ainda não dizem por onde falaram (ver `stampLegacyConversations`).
    if (!existing) await stampLegacyConversations(tenantId);
    await prisma.whatsappInstance.upsert({
      where: instanceKey(tenantId, "evolution", unitId, slot),
      create: { tenantId, unitId, slot, provider: "evolution", externalId: res.externalId, status: res.status },
      update: { externalId: res.externalId, status: res.status },
    });
    revalidatePath("/integracoes", "layout");
    revalidatePath("/inicio");
    const notice = live?.cause ? QR_NOTICE[live.cause] : undefined;
    return { ok: true, status: res.status, qrCode: res.qrCode, ...(notice ? { notice } : {}) };
  } catch {
    logProtectedFailure("[whatsapp] gerar QR falhou");
    return { ok: false, error: QR_UNREACHABLE };
  }
}

export async function connectWhatsapp(requestedUnit?: string, slot?: number): Promise<ConnectResult> {
  return startQr(requestedUnit, validSlot(slot));
}

/** Posição vinda da tela: Server Action é endpoint público, então só inteiro pequeno passa. */
const MAX_QR_SLOT = 19;
function validSlot(slot: unknown): number {
  return typeof slot === "number" && Number.isInteger(slot) && slot >= 0 && slot <= MAX_QR_SLOT ? slot : 0;
}

/**
 * "Adicionar número": abre a próxima posição livre da unidade e já devolve o
 * código. O limite do plano (`maxWhatsappNumbers`) é conferido em `startQr`.
 */
export async function addWhatsappNumber(requestedUnit?: string): Promise<ConnectResult & { slot?: number }> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const rows = await prisma.whatsappInstance.findMany({
    where: { tenantId, unitId, provider: "evolution" },
    select: { slot: true },
  });
  const taken = new Set(rows.map((r) => r.slot));
  let slot = 0;
  while (taken.has(slot)) slot += 1;
  if (slot > MAX_QR_SLOT) return { ok: false, error: "Esta unidade já tem o máximo de números." };
  const res = await startQr(requestedUnit, slot);
  return { ...res, slot };
}

/**
 * "Cancelar" um número que ainda não leu o código: tira a linha da lista. Número
 * conectado não passa por aqui (desconectar é outra ação) e número que já teve
 * conversas fica, porque elas apontam para ele. A instância na Evolution não é
 * apagada (levaria o histórico junto): o nome é fixo e o próximo "Adicionar
 * número" a reaproveita.
 */
export async function cancelWhatsappNumber(requestedUnit: string | undefined, slot: number): Promise<ConnectResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const row = await prisma.whatsappInstance.findUnique({ where: instanceKey(tenantId, "evolution", unitId, validSlot(slot)) });
  if (!row) return { ok: true, status: "disconnected" };
  if (row.status === "connected") return { ok: false, error: "Este número está conectado. Use Desconectar." };
  const conversations = await prisma.conversation.count({ where: { tenantId, whatsappInstanceId: row.id } });
  if (conversations > 0) return { ok: false, error: "Este número já teve conversas e não pode ser removido." };
  await prisma.whatsappInstance.delete({ where: { id: row.id } });
  revalidatePath("/integracoes", "layout");
  return { ok: true, status: "disconnected" };
}

/** Nome do número ("Recepção", "Comercial"), só para a pessoa se achar na lista. */
export async function labelWhatsappNumber(requestedUnit: string | undefined, slot: number, label: string): Promise<ConnectResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const clean = label.trim().slice(0, 40);
  const res = await prisma.whatsappInstance.updateMany({
    where: { tenantId, unitId, provider: "evolution", slot: validSlot(slot) },
    data: { label: clean || null },
  });
  if (!res.count) return { ok: false, error: "Número não encontrado." };
  revalidatePath("/integracoes", "layout");
  return { ok: true, status: "disconnected" };
}

export async function refreshWhatsappStatus(requestedUnit?: string, slot?: number): Promise<ConnectResult> {
  const position = validSlot(slot);
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  // Pedir o QR gasta o `QRCODE_LIMIT` da Evolution: com o QR desligado pelo
  // admin nem pergunta ao provedor.
  if (!(await isEvolutionEnabled(tenantId))) {
    return { ok: false, error: EVOLUTION_WHATSAPP_NOT_ENABLED };
  }
  // Só a linha da Evolution: a Meta não usa código QR e tem a sua própria.
  const instance = await prisma.whatsappInstance.findUnique({
    where: instanceKey(tenantId, "evolution", unitId, position),
  });
  if (!instance?.externalId) return { ok: false, error: "Ainda não há código gerado para este número. Clique em Gerar código." };
  const provider = getWhatsAppProvider("evolution");
  if (!provider.isConfigured()) {
    return { ok: false, error: "A conexão por código QR não está disponível neste ambiente. Fale com o suporte da Mavellium." };
  }

  try {
    const res = await provider.getQrCode(instance.externalId);
    await prisma.whatsappInstance.update({
      where: instanceKey(tenantId, "evolution", unitId, position),
      data: { status: res.status },
    });

    // Só a TRANSIÇÃO para conectado vira evento. Esta função é chamada em
    // laço enquanto a tela espera o QR ser lido; registrar cada passagem
    // encheria a trilha de "ainda aguardando" a cada poucos segundos.
    if (res.status === "connected" && instance.status !== "connected") {
      await recordAudit({
        event: "whatsapp.connected",
        target: { type: "WhatsappInstance", id: instance.id, label: "WhatsApp" },
        before: { status: instance.status },
        after: { status: res.status },
      });
    }

    revalidatePath("/integracoes", "layout");
    revalidatePath("/inicio");
    return { ok: true, status: res.status, qrCode: res.qrCode };
  } catch {
    logProtectedFailure("[whatsapp] conferir a conexão falhou");
    return { ok: false, error: QR_UNREACHABLE };
  }
}
