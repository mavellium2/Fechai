"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSuperadmin } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import { buildCloneBlueprint } from "@/modules/agent-intelligence/clone-blueprint";
import { cloneSelectionSchema, type CloneBlueprint } from "@/modules/agent-intelligence/clone-policy";
import { cloneAgentWithSelection } from "@/modules/agent-intelligence/clone-service";
import { setDocumentReusability } from "@/modules/agent-intelligence/document-governance";

export type LoadBlueprintResult =
  | { ok: true; blueprint: CloneBlueprint }
  | { ok: false; error: string };

export async function loadCloneBlueprintAction(sourceAgentId: string): Promise<LoadBlueprintResult> {
  await requireSuperadmin();
  const parsed = z.string().trim().min(1).max(64).safeParse(sourceAgentId);
  if (!parsed.success) return { ok: false, error: "Agente de origem inválido." };

  const blueprint = await buildCloneBlueprint(parsed.data);
  if (!blueprint) return { ok: false, error: "Agente de origem não encontrado." };
  return { ok: true, blueprint };
}

export type CustomAgentCloneActionResult = {
  ok: boolean;
  error?: string;
  info?: string;
  agentId?: string;
  name?: string;
  warnings?: string[];
  sanitizedFields?: string[];
  transferredCount?: number;
  blockedCount?: number;
};

const customCloneInputSchema = z.object({
  sourceAgentId: z.string().trim().min(1).max(64),
  destinationTenantId: z.string().trim().min(1).max(64),
  name: z.string().trim().max(60).optional(),
  selection: cloneSelectionSchema,
});

export async function cloneAgentCustomAction(input: unknown): Promise<CustomAgentCloneActionResult> {
  const session = await requireSuperadmin();
  const parsed = customCloneInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Confira o agente, a empresa de destino e o que foi marcado." };
  }
  if (parsed.data.selection.items.length === 0) {
    return { ok: false, error: "Marque pelo menos um item para copiar." };
  }

  const result = await cloneAgentWithSelection({
    sourceAgentId: parsed.data.sourceAgentId,
    destinationTenantId: parsed.data.destinationTenantId,
    name: parsed.data.name,
    selection: parsed.data.selection,
    actor: { id: session.user.id, email: session.user.email ?? null },
  });
  if (!result.ok) return result;

  await recordAudit({
    event: "admin.agent_replicated",
    tenantId: parsed.data.destinationTenantId,
    target: { type: "Agent", id: result.agentId, label: result.name },
    after: {
      name: result.name,
      sourceAgentId: parsed.data.sourceAgentId,
      recordId: result.recordId,
      transferredCount: result.transferredCount,
      sanitizedFields: result.sanitizedFields,
    },
    meta: { warnings: result.warnings, blockedCount: result.blockedCount },
  });

  revalidatePath("/admin/agentes");
  revalidatePath("/admin/configuracoes/historico");

  return {
    ok: true,
    agentId: result.agentId,
    name: result.name,
    warnings: result.warnings,
    sanitizedFields: result.sanitizedFields,
    transferredCount: result.transferredCount,
    blockedCount: result.blockedCount,
    info: result.warnings.length
      ? `${result.name} foi copiado e está desligado. ${result.warnings.join(" ")}`
      : `${result.name} foi copiado e está desligado, pronto para revisão.`,
  };
}

export type ToggleReusableResult = {
  ok: boolean;
  error?: string;
  info?: string;
  reusable?: boolean;
};

export async function toggleDocumentReusableAction(input: {
  agentId: string;
  documentId: string;
  reusable: boolean;
}): Promise<ToggleReusableResult> {
  await requireSuperadmin();
  const parsed = z
    .object({
      agentId: z.string().trim().min(1).max(64),
      documentId: z.string().trim().min(1).max(64),
      reusable: z.boolean(),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Documento inválido." };

  const result = await setDocumentReusability(parsed.data);
  if (!result.ok) return result;

  await recordAudit({
    event: "admin.knowledge_reusability_changed",
    tenantId: result.tenantId,
    target: { type: "KnowledgeDocument", id: result.documentId, label: result.title },
    before: { reusable: !result.reusable },
    after: { reusable: result.reusable },
  });

  revalidatePath("/admin/agentes");
  revalidatePath(`/admin/agentes/${parsed.data.agentId}/inteligencia`);
  return {
    ok: true,
    reusable: result.reusable,
    info: result.reusable
      ? "Documento liberado para cópias."
      : "Documento fica só nesta empresa.",
  };
}
