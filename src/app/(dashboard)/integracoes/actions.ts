"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { ensurePrimaryUnit, resolveUnitId } from "@/modules/units/units";
import { teamLimitProblem } from "@/modules/billing/team-limits";
import { prisma } from "@/lib/prisma";
import { randomBytes } from "node:crypto";
import { getWhatsAppProvider } from "@/modules/whatsapp";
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
  const { tenantId } = await requirePermission("integracoes:gerenciar");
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

    revalidatePath("/integracoes");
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
  const { tenantId } = await requirePermission("integracoes:gerenciar");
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
    revalidatePath("/integracoes");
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

export async function connectWhatsapp(requestedUnit?: string): Promise<ConnectResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  const primary = await ensurePrimaryUnit(tenantId);
  if (!(await isEvolutionEnabled(tenantId))) {
    return { ok: false, error: EVOLUTION_WHATSAPP_NOT_ENABLED };
  }
  const provider = getWhatsAppProvider("evolution");

  if (!provider.isConfigured()) {
    return { ok: false, error: "Evolution API não configurada (EVOLUTION_API_URL / EVOLUTION_API_KEY)." };
  }

  try {
    const existing = await prisma.whatsappInstance.findUnique({
      where: instanceKey(tenantId, "evolution", unitId),
    });

    // Instância que existe mas NÃO está conectada: desloga antes de pedir o QR.
    //
    // A Evolution conta os QRs que gera e, ao bater `QRCODE_LIMIT` (30 por
    // padrão), marca a sessão como `refused` e para de aceitar leitura — o
    // celular passa a responder "não foi possível conectar o dispositivo" em
    // TODA tentativa, por mais rápido que se escaneie. Esse contador só zera
    // com um logout de verdade, e o nosso estava quebrado (mandava POST numa
    // rota DELETE), então ele só subia. Pedir QR sobre uma sessão meia-morta
    // era empilhar código novo em cima do problema.
    //
    // Só quando NÃO está conectada: deslogar um número que está atendendo
    // derruba o atendimento para gerar um QR que ninguém pediu.
    //
    // A condição olha o estado VIVO, não `existing.status`: aquele campo é a
    // lembrança do dia da conexão e continua "connected" mesmo com a sessão
    // morta há dias. Guardar o logout atrás dele significava justamente pular
    // a limpeza no caso em que ela era necessária — e o contador de QR seguia
    // subindo até a instância recusar toda leitura.
    //
    // O `?.` e o catch cobrem provedor que não implemente a checagem: ela é um
    // upgrade do diagnóstico, e conectar o WhatsApp não pode depender dela —
    // sem QR a pessoa fica sem saída nenhuma nesta tela.
    const liveState = existing?.externalId
      ? await provider
          .getConnectionState?.(existing.externalId)
          .catch(() => null)
          .then((s) => s ?? null)
      : null;
    const realmenteConectado = liveState?.reachable === true && liveState.status === "connected";

    // Sem estado vivo (provedor sem a checagem, ou ela falhou), cai no
    // critério antigo — `status` do banco — em vez de decidir no escuro.
    const pulaLogout = liveState
      ? realmenteConectado || liveState.exists === false
      : existing?.status === "connected";

    if (existing?.externalId && !pulaLogout) {
      try {
        await provider.disconnect(existing.externalId);
      } catch {
        // Sessão já limpa devolve erro, e isso é exatamente o estado que
        // queríamos — seguir para o QR é o certo. Falha real também não pode
        // travar aqui: sem QR a pessoa não tem o que fazer nesta tela.
        logProtectedFailure("[whatsapp] logout antes de gerar QR falhou");
      }
    }

    // A instância pode ter sumido do provedor (apagada por fora, limpeza, ou
    // um container recriado) enquanto o nosso banco ainda diz "connected".
    // Nesse caso pedir QR para ela devolve 404 e a tela trava sem saída: o
    // botão "Conectar" falha justamente quando é a única coisa que resolveria.
    // Checar antes é barato e transforma o beco sem saída em criar de novo.
    let externalId = existing?.externalId ?? null;
    if (externalId && liveState?.reachable && !liveState.exists) {
      console.warn("[whatsapp] instância indisponível; recriando");
      externalId = null;
    }

    // Instância já criada: só atualiza o QR. Recriar com o mesmo nome devolve
    // 403 da Evolution (instância em uso) e quebrava a tela na 2ª visita.
    // SEG-22: número novo conta no limite do plano.
    if (!existing?.externalId) {
      const limit = await teamLimitProblem(tenantId, "whatsappNumbers");
      if (limit) return { ok: false, error: limit };
    }
    const res = externalId
      ? { externalId, ...(await provider.getQrCode(externalId)) }
      : await provider.createInstance(tenantId, unitId === primary.id ? {} : { unitKey: unitId });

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
      where: instanceKey(tenantId, "evolution", unitId),
      create: { tenantId, unitId, provider: "evolution", externalId: res.externalId, status: res.status },
      update: { externalId: res.externalId, status: res.status },
    });
    revalidatePath("/integracoes");
    revalidatePath("/inicio");
    return { ok: true, status: res.status, qrCode: res.qrCode };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Falha ao conectar" };
  }
}

export async function refreshWhatsappStatus(requestedUnit?: string): Promise<ConnectResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  // Pedir o QR gasta o `QRCODE_LIMIT` da Evolution: com o QR desligado pelo
  // admin nem pergunta ao provedor.
  if (!(await isEvolutionEnabled(tenantId))) {
    return { ok: false, error: EVOLUTION_WHATSAPP_NOT_ENABLED };
  }
  // Só a linha da Evolution: a Meta não usa código QR e tem a sua própria.
  const instance = await prisma.whatsappInstance.findUnique({
    where: instanceKey(tenantId, "evolution", unitId),
  });
  if (!instance?.externalId) return { ok: false, error: "Nenhuma instância criada ainda." };
  const provider = getWhatsAppProvider("evolution");
  if (!provider.isConfigured()) return { ok: false, error: "Evolution API não configurada." };

  try {
    const res = await provider.getQrCode(instance.externalId);
    await prisma.whatsappInstance.update({
      where: instanceKey(tenantId, "evolution", unitId),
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

    revalidatePath("/integracoes");
    revalidatePath("/inicio");
    return { ok: true, status: res.status, qrCode: res.qrCode };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Falha ao atualizar" };
  }
}
