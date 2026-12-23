"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { getSupportAccess } from "@/lib/impersonation";
import type { ActionResult } from "@/components/ui/toast/types";
import { prisma } from "@/lib/prisma";
import { requireSuperadmin } from "@/lib/session";
import { recordChange } from "@/modules/audit/log";
import { closeWhatsappIncidents } from "@/modules/whatsapp/incidents";
import { activateCrm } from "@/modules/opportunities/activation";
import { acknowledgeQrIncident } from "@/modules/whatsapp/qr-alerts";
import { setCrmEnabled } from "@/modules/crm/activation";
import { logProtectedFailure } from "@/lib/protected-log";

export async function assumeQrIncident(tenantId: string, id: string): Promise<ActionResult> {
  const session = await requireSuperadmin();
  if (typeof tenantId !== "string" || typeof id !== "string" || !tenantId || !id) {
    return { ok: false, error: "Incidente inválido." };
  }
  const assumed = await acknowledgeQrIncident(tenantId, id, session.user.id);
  revalidatePath("/admin/clientes");
  return assumed ? { ok: true, info: "Você assumiu o incidente." }
    : { ok: false, error: "Incidente encerrado ou já assumido." };
}

export type TenantMetaWhatsappAccessResult = {
  ok: boolean;
  error?: string;
  info?: string;
};

/**
 * Libera ou recolhe a alternativa oficial da Meta para uma conta.
 *
 * Ao recolher, só a conexão Meta da conta é desligada localmente: a Evolution
 * (QR code) é outra linha e segue atendendo. Os segredos ficam preservados
 * para uma reativação futura; apagar credenciais aqui tornaria um toggle
 * administrativo desnecessariamente destrutivo.
 */
export async function setTenantMetaWhatsappEnabled(
  tenantId: string,
  enabled: boolean,
): Promise<TenantMetaWhatsappAccessResult> {
  await requireSuperadmin();
  if (typeof enabled !== "boolean") {
    return { ok: false, error: "Estado inválido para a API oficial da Meta." };
  }

  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      name: true,
      metaWhatsappEnabled: true,
      whatsappInstances: { select: { provider: true, status: true } },
    },
  });
  if (!before) return { ok: false, error: "Cliente não encontrado." };

  const disconnectingMeta =
    !enabled &&
    before.whatsappInstances.some((i) => i.provider === "meta" && i.status !== "disconnected");
  await prisma.$transaction([
    prisma.tenant.update({
      where: { id: tenantId },
      data: { metaWhatsappEnabled: enabled },
    }),
    ...(disconnectingMeta
      ? [
          prisma.whatsappInstance.updateMany({
            where: { tenantId, provider: "meta" },
            data: { status: "disconnected" },
          }),
        ]
      : []),
  ]);

  await recordChange({
    event: "admin.meta_whatsapp_access_changed",
    target: { type: "Tenant", id: tenantId, label: before.name },
    before: { metaWhatsappEnabled: before.metaWhatsappEnabled },
    after: { metaWhatsappEnabled: enabled },
    meta: { disconnectedMeta: disconnectingMeta },
    tenantId,
  });

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
  revalidatePath("/integracoes");
  revalidatePath("/inicio");
  return {
    ok: true,
    info: enabled
      ? "API oficial da Meta liberada para este cliente."
      : disconnectingMeta
        ? "API oficial ocultada e conexão Meta interrompida. As credenciais foram preservadas."
        : "API oficial da Meta ocultada para este cliente.",
  };
}

export type TenantEvolutionWhatsappAccessResult = TenantMetaWhatsappAccessResult;

/**
 * Liga ou desliga o WhatsApp por QR (Evolution) de uma conta.
 *
 * Desligar só muda a flag: a sessão do QR e a linha `WhatsappInstance` ficam
 * como estão (nada de logout, nada de apagar credencial), então reativar volta
 * na hora, sem novo QR. O bloqueio é aplicado na leitura
 * (`listWhatsappChannels`), no webhook, no monitor de saúde e nas ações de
 * conexão. A linha da Meta não é tocada.
 */
export async function setTenantEvolutionWhatsappEnabled(
  tenantId: string,
  enabled: boolean,
): Promise<TenantEvolutionWhatsappAccessResult> {
  await requireSuperadmin();
  if (typeof enabled !== "boolean") {
    return { ok: false, error: "Estado inválido para o WhatsApp por QR." };
  }

  const before = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true, evolutionWhatsappEnabled: true },
  });
  if (!before) return { ok: false, error: "Cliente não encontrado." };

  if (before.evolutionWhatsappEnabled !== enabled) {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { evolutionWhatsappEnabled: enabled },
    });

    // Desligar por decisão do admin não é queda: fecha a em aberto, como o
    // "Desconectar" do painel, para o relatório mensal não contá-la como falha.
    if (!enabled) await closeWhatsappIncidents(tenantId, "evolution");

    await recordChange({
      event: "admin.evolution_whatsapp_access_changed",
      target: { type: "Tenant", id: tenantId, label: before.name },
      before: { evolutionWhatsappEnabled: before.evolutionWhatsappEnabled },
      after: { evolutionWhatsappEnabled: enabled },
      tenantId,
    });
  }

  revalidatePath("/admin/clientes");
  revalidatePath("/admin/configuracoes/historico");
  revalidatePath("/integracoes");
  revalidatePath("/inicio");
  return {
    ok: true,
    info: enabled
      ? "WhatsApp por QR liberado para este cliente."
      : "WhatsApp por QR desligado. A sessão foi mantida e volta ao reativar.",
  };
}

/** Libera a conta somente depois de preparar o pipeline e a base de leads. */
export async function setTenantCrmEnabled(
  tenantId: string,
  enabled: boolean,
): Promise<ActionResult> {
  // A sessão real autoriza a mudança e permite retornar feedback ao controle modal.
  const session = await auth();
  if (!session?.user) {
    return { ok: false, code: "auth", error: "Sua sessão expirou. Faça login novamente." };
  }
  if (session.user.role !== "SUPERADMIN" || session.user.totpVerified !== true) {
    return { ok: false, code: "forbidden", error: "O acesso ao CRM é gerenciado pelo superadministrador." };
  }
  if (await getSupportAccess(session.user.id)) {
    return { ok: false, code: "forbidden", error: "Encerre a sessão de suporte para alterar o acesso ao CRM." };
  }
  if (typeof tenantId !== "string" || !tenantId.trim() || typeof enabled !== "boolean") {
    return { ok: false, code: "validation", error: "Informe um cliente e um estado válidos para o CRM." };
  }

  let result: Awaited<ReturnType<typeof setCrmEnabled>>;
  let funnels = false;
  try {
    // Liberar traz junto os funis, o quadro ligado e as oportunidades do histórico.
    if (enabled) {
      const activation = await activateCrm(tenantId);
      result = activation.crm;
      funnels = activation.funnels;
    } else result = await setCrmEnabled(tenantId, false);
  } catch {
    logProtectedFailure("[admin] falha ao alterar acesso ao CRM");
    return { ok: false, code: "server", error: "Não foi possível salvar o acesso ao CRM. Tente novamente." };
  }

  if (result === "not_found") return { ok: false, code: "validation", error: "Cliente não encontrado." };
  if (result === "inactive") {
    return { ok: false, code: "validation", error: "Reative o cliente antes de liberar o CRM." };
  }

  revalidatePath("/admin/clientes");
  if (result === "superseded") {
    return {
      ok: false,
      code: "validation",
      error: "Outra solicitação de acesso ao CRM foi iniciada para este cliente. Confira o estado atual.",
    };
  }
  if (funnels) {
    await recordChange({
      event: "admin.funnel_board_enabled",
      target: { type: "Tenant", id: tenantId },
      before: { funnelBoard: false },
      after: { funnelBoard: true },
      tenantId,
    });
  }
  if (result === "changed") {
    await recordChange({
      event: "admin.crm_access_changed",
      target: { type: "Tenant", id: tenantId },
      before: { crmEnabled: !enabled },
      after: { crmEnabled: enabled },
      tenantId,
    });
    revalidatePath("/admin/configuracoes/historico");
    revalidatePath("/crm");
    revalidatePath("/inicio");
  }
  return { ok: true, info: enabled ? "CRM liberado para este cliente." : "Acesso ao CRM desativado." };
}
