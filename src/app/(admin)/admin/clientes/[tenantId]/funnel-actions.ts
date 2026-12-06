"use server";

import { revalidatePath } from "next/cache";
import { requireSuperadmin } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import {
  applyFunnelMigration, previewFunnelMigration, undoFunnelMigration,
  type MigrationPreview, type MigrationUnavailable,
} from "@/modules/opportunities/migration";

const UNAVAILABLE: Record<MigrationUnavailable, string> = {
  not_found: "Cliente não encontrado.",
  crm_disabled: "Libere o CRM para este cliente antes de migrar.",
  niche: "Os funis padrão são de clínica odontológica; este cliente é de outro nicho.",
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
  await recordAudit({ event: "admin.funnels_migration_undone", target: { type: "Tenant", id: tenantId }, tenantId, meta: { removidas: result.removed } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true, info: `Migração desfeita: ${result.removed} oportunidades apagadas.` };
}
