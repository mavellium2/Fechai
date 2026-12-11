import { setCrmEnabled } from "@/modules/crm/activation";
import { applyFunnelMigration, setFunnelBoard } from "./migration";
import { alignAttendance, ensureAttendanceColumns } from "./attendance";
import { syncSignalOpportunities } from "./signals";

export type CrmActivation = Awaited<ReturnType<typeof setCrmEnabled>> & string;

/**
 * Liberar o CRM já traz tudo: os funis, o quadro ligado e as oportunidades
 * que o histórico importado indica. Contas de nicho sem funis ficam só com o CRM.
 */
export async function activateCrm(tenantId: string): Promise<{ crm: CrmActivation; funnels: boolean; created: number }> {
  const crm = await setCrmEnabled(tenantId, true);
  if (crm !== "changed" && crm !== "unchanged") return { crm, funnels: false, created: 0 };
  const migrated = await applyFunnelMigration(tenantId);
  // O quadro já ligado (ativação repetida) segue como está.
  if (typeof migrated === "string" && migrated !== "board_enabled") return { crm, funnels: false, created: 0 };
  const board = await setFunnelBoard(tenantId, true);
  if (board === "changed" || board === "unchanged") {
    if (await ensureAttendanceColumns(tenantId)) await alignAttendance(tenantId);
    return { crm, funnels: true, created: await syncSignalOpportunities(tenantId) };
  }
  return { crm, funnels: false, created: 0 };
}
