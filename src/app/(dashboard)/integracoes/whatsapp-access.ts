import { prisma } from "@/lib/prisma";

export async function tenantCanUseMetaWhatsapp(tenantId: string): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { metaWhatsappEnabled: true },
  });
  return tenant?.metaWhatsappEnabled === true;
}

export const META_WHATSAPP_NOT_ENABLED =
  "A API oficial da Meta ainda não foi habilitada pelo administrador para esta conta.";

export const EVOLUTION_WHATSAPP_NOT_ENABLED =
  "A conexão por QR code foi desativada pelo administrador para esta conta.";

/**
 * A conexão de um provedor da conta. Cada provedor tem a sua linha
 * (`@@unique([tenantId, provider])`): a Evolution e a Meta ficam conectadas ao
 * mesmo tempo, e mexer numa nunca toca na outra.
 */
export const instanceKey = (tenantId: string, provider: "evolution" | "meta", unitId: string, slot = 0) => ({
  // SEG-07: uma linha por provedor, unidade e posição. Sem unidade escolhida na
  // tela, é a principal (`resolveUnitId`). A Meta fica sempre na posição 0; o QR
  // code pode ter várias posições na mesma unidade.
  tenantId_provider_unitId_slot: { tenantId, provider, unitId, slot },
});

export type WhatsappControlResult = { ok: boolean; error?: string; info?: string };
