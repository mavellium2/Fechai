"use server";

import { revalidatePath } from "next/cache";
import { requireSuperadmin } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import {
  applyFunnelMigration, previewFunnelMigration, setFunnelBoard, undoFunnelMigration,
  type MigrationPreview, type MigrationUnavailable,
} from "@/modules/opportunities/migration";

const UNAVAILABLE: Record<MigrationUnavailable, string> = {
  not_found: "Cliente não encontrado.",
  crm_disabled: "Libere o CRM para este cliente antes de migrar.",
  niche: "Os funis padrão são de clínica odontológica; este cliente é de outro nicho.",
  board_enabled: "Desligue o CRM com funis antes: atualizar agora apagaria o que a clínica já moveu.",
};

type Failure = { ok: false; error: string };
type Changed = { ok: true; info: string } | Failure;

const validId = (tenantId: unknown): tenantId is string => typeof tenantId === "string" && tenantId.length > 0;

function failure(error: unknown): Failure {
  console.error("[admin] falha na migração dos funis", error);
  return { ok: false, error: "Não foi possível concluir. Nada foi gravado pela metade; tente novamente." };
}

export async function previewFunnels(tenantId: string): Promise<{ ok: true; preview: MigrationPreview } | Failure> {
  await requireSuperadmin();
  if (!validId(tenantId)) return { ok: false, error: UNAVAILABLE.not_found };
  try {
    const preview = await previewFunnelMigration(tenantId);
    return typeof preview === "string" ? { ok: false, error: UNAVAILABLE[preview] } : { ok: true, preview };
  } catch (error) {
    return failure(error);
  }
}

export async function applyFunnels(tenantId: string): Promise<Changed> {
  await requireSuperadmin();
  if (!validId(tenantId)) return { ok: false, error: UNAVAILABLE.not_found };
  let result: Awaited<ReturnType<typeof applyFunnelMigration>>;
  try {
    result = await applyFunnelMigration(tenantId);
  } catch (error) {
    return failure(error);
  }
  if (typeof result === "string") return { ok: false, error: UNAVAILABLE[result] };
  await recordAudit({
    event: "admin.funnels_migrated", target: { type: "Tenant", id: tenantId }, tenantId,
    meta: { criadas: result.created, alteradas: result.updated, removidas: result.removed, total: result.total, foraDoPerfil: result.skipped },
  });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true, info: `Funis atualizados: ${result.created} criadas, ${result.updated} alteradas e ${result.removed} removidas.` };
}

export async function undoFunnels(tenantId: string): Promise<Changed> {
  await requireSuperadmin();
  if (!validId(tenantId)) return { ok: false, error: UNAVAILABLE.not_found };
  let result: Awaited<ReturnType<typeof undoFunnelMigration>>;
  try {
    result = await undoFunnelMigration(tenantId);
  } catch (error) {
    return failure(error);
  }
  if (result === "not_migrated") return { ok: false, error: "Este cliente não está migrado." };
  if (result === "board_enabled") return { ok: false, error: "Desligue o CRM com funis antes de desfazer a migração." };
  await recordAudit({ event: "admin.funnels_migration_undone", target: { type: "Tenant", id: tenantId }, tenantId, meta: { removidas: result.removed } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true, info: `Migração desfeita: ${result.removed} oportunidades apagadas.` };
}

export async function toggleFunnelBoard(tenantId: string, enabled: boolean): Promise<Changed> {
  await requireSuperadmin();
  if (!validId(tenantId) || typeof enabled !== "boolean") return { ok: false, error: UNAVAILABLE.not_found };
  let result: Awaited<ReturnType<typeof setFunnelBoard>>;
  try {
    result = await setFunnelBoard(tenantId, enabled);
  } catch (error) {
    return failure(error);
  }
  if (result === "not_migrated") return { ok: false, error: "Aplique a migração antes de ligar o CRM com funis." };
  if (result !== "changed" && result !== "unchanged") return { ok: false, error: UNAVAILABLE[result] };
  if (result === "changed") {
    await recordAudit({ event: enabled ? "admin.funnel_board_enabled" : "admin.funnel_board_disabled", target: { type: "Tenant", id: tenantId }, tenantId });
  }
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true, info: enabled ? "CRM com funis ligado para este cliente." : "O cliente voltou ao CRM anterior." };
}
