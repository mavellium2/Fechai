import { prisma } from "../../src/lib/prisma";
import { notifyAuditFailure } from "../../src/modules/audit/alert";
import { parseAuditAnchor, verifyAuditIntegrity } from "../../src/modules/audit/integrity";
import { verifyAuditRuntimeRole } from "../../src/modules/audit/runtime-role";

export async function scanAuditIntegrity() {
  let permissions, report;
  try {
    const anchor = parseAuditAnchor(process.env.AUDIT_ANCHOR?.trim() || undefined);
    if (!anchor) throw new Error("Âncora inválida.");
    permissions = await verifyAuditRuntimeRole(prisma);
    if (!permissions.ok) await notifyAuditFailure("permissions");
    report = await verifyAuditIntegrity(prisma, anchor);
  } catch {
    await notifyAuditFailure("unavailable");
    throw new Error("Não foi possível conferir a auditoria.");
  }
  if (!permissions.ok || !report.integra) throw new Error("Falha na verificação da auditoria.");
  // A âncora confiável fica sob controle externo. A fila recebe apenas as contagens.
  return { selados: report.selados, legados: report.legados };
}
