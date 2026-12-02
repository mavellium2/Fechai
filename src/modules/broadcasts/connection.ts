import { prisma } from "@/lib/prisma";
import {
  getWhatsAppProviderForInstance,
  WHATSAPP_PROVIDER_SELECT,
} from "@/modules/whatsapp/meta-config";
import { MetaCloudProvider } from "@/modules/whatsapp/meta";
import { isBroadcastSimulation, simulatedBroadcastConnection } from "./simulation";

export type BroadcastConnection = {
  provider: MetaCloudProvider;
  phoneNumberId: string;
  displayPhone: string | null;
  /** A linha do número (SEG-07): a conversa aberta pelo disparo fica nela. */
  instanceId?: string | null;
};

/**
 * O número oficial da Meta pelo qual os Disparos saem. Com `phoneNumberId`, o
 * número de um disparo já criado (SEG-07: cada unidade pode ter o seu, e um
 * disparo sai sempre pelo número em que foi preparado). Sem ele, o da unidade
 * principal: com mais de um número, a escolha nunca é ao acaso.
 */
export async function getBroadcastConnection(tenantId: string, phoneNumberId?: string | null): Promise<BroadcastConnection | null> {
  if (isBroadcastSimulation()) {
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, metaWhatsappEnabled: true, status: "active" },
      select: { id: true },
    });
    return tenant ? simulatedBroadcastConnection() : null;
  }
  const instance = await prisma.whatsappInstance.findFirst({
    where: {
      tenantId,
      provider: "meta",
      status: "connected",
      tenant: { metaWhatsappEnabled: true, status: "active" },
      ...(phoneNumberId ? { OR: [{ metaPhoneNumberId: phoneNumberId }, { metaPhoneNumberId: null, externalId: phoneNumberId }] } : {}),
    },
    orderBy: [{ unit: { isPrimary: "desc" } }, { id: "asc" }],
    select: { ...WHATSAPP_PROVIDER_SELECT, id: true, metaDisplayPhone: true },
  });
  if (!instance) return null;
  const provider = getWhatsAppProviderForInstance(instance);
  if (
    !(provider instanceof MetaCloudProvider) ||
    !provider.isConfigured() ||
    !instance.metaBusinessAccountId
  )
    return null;
  return {
    provider,
    phoneNumberId: instance.metaPhoneNumberId ?? instance.externalId!,
    displayPhone: instance.metaDisplayPhone,
    instanceId: instance.id,
  };
}
