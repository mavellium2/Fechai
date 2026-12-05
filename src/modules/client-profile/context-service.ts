import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CONTEXT_LABELS, contextText, parseContext, type ContextField } from "./context";
import type { InsightKey } from "./insights";

/** Quem chama já conferiu `requireSuperadmin`. Grava só os campos da tela que salvou. */
export async function saveContext(input: {
  tenantId: string;
  section: "partners" | "media" | InsightKey;
  fields: readonly ContextField[];
  data: Partial<Record<ContextField, string>>;
  actor: { id: string; label: string };
}) {
  const { tenantId, section, fields, data, actor } = input;
  return prisma.$transaction(async (tx) => {
    const profile = await tx.tenantProfile.findUnique({ where: { tenantId }, select: { context: true } });
    const current = parseContext(profile?.context);
    const next = parseContext({ ...current, ...Object.fromEntries(fields.map((field) => [field, data[field] ?? ""])) });
    const changes = fields.filter((field) => (current[field] ?? "") !== (next[field] ?? ""));
    if (!changes.length) return [];
    const context = next as Prisma.InputJsonObject;
    await tx.tenantProfile.upsert({ where: { tenantId }, create: { tenantId, context }, update: { context } });
    await tx.tenantProfileHistory.createMany({
      data: changes.map((field) => ({
        tenantId, section, field: CONTEXT_LABELS[field],
        oldValue: contextText(field, current[field]) ?? Prisma.DbNull,
        newValue: contextText(field, next[field]) ?? Prisma.DbNull,
        source: "admin", changedById: actor.id, changedByLabel: actor.label,
      })),
    });
    return changes.map((field) => CONTEXT_LABELS[field]);
  });
}
