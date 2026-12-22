import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";

type Subject = { leadId: string; conversationId?: string; appointments: string[]; phones: string[] };

// O fechamento congela os cálculos. Desvincule apenas a evidência individual,
// inclusive nas versões antigas, sem reconstruir métricas a partir da base viva.
function reportRedactor(subject: Subject) {
  const keys = new Set([subject.leadId, subject.conversationId, ...subject.appointments].filter(Boolean));
  const aliases = new Map<string, string>();
  const phonePatterns = subject.phones.filter((value) => /^\+?\d{8,15}$/.test(value)).map((value) => {
    const digits = value.replace(/\D/g, "").split("").join("[.() \\-]*");
    return new RegExp("(?<!\\d)\\+?" + digits + "(?!\\d)", "g");
  });
  let changed = false;
  function alias(id: string) {
    changed = true;
    if (!aliases.has(id)) aliases.set(id, "anon-" + randomUUID());
    return aliases.get(id)!;
  }
  function visit(node: Prisma.JsonValue, related = false): Prisma.JsonValue {
    if (Array.isArray(node)) return node.map((entry) => visit(entry, related));
    if (!node || typeof node !== "object") {
      if (typeof node !== "string") return node;
      if (keys.has(node)) return alias(node);
      const text = phonePatterns.reduce((result, pattern) => result.replace(pattern, "[removido]"), node);
      if (text !== node) changed = true;
      return text;
    }
    const matches = related || Object.values(node).some((entry) => typeof entry === "string" && keys.has(entry));
    const copy: Prisma.JsonObject = {};
    for (const [key, entry] of Object.entries(node)) {
      if (entry === undefined) continue;
      if (matches && typeof entry === "string" && /^(?:id|.*Id)$/.test(key) && !["agentId", "unitId", "campaignId"].includes(key)) {
        copy[key] = alias(entry);
      } else if (matches && /^(?:patientName|name|phone|email|contactName|lastName|city|notes|comment|age|whatsappName)$/i.test(key)) {
        if (entry !== null) changed = true;
        copy[key] = null;
      } else {
        copy[key] = visit(entry, matches);
      }
    }
    return copy;
  }
  return (value: Prisma.JsonValue) => {
    changed = false;
    const result = visit(value);
    return changed ? result as Prisma.InputJsonValue : undefined;
  };
}

export async function redactContactReports(db: Prisma.TransactionClient, tenantId: string, subject: Subject) {
  let changed = 0;
  const redact = reportRedactor(subject);
  // A revisão e o fechamento usam o updatedAt da linha principal. Trave antes
  // da leitura para preservar uma revisão concorrente e sua versão publicada.
  await db.$queryRaw`SELECT id FROM "MonthlyRoiReport" WHERE "tenantId" = ${tenantId} ORDER BY id FOR UPDATE`;
  const reports = await db.monthlyRoiReport.findMany({
    where: { tenantId }, select: {
      id: true, snapshot: true, caseFacts: true, highlights: true, featuredCase: true, adjustments: true,
      nextMonth: true, limitationsNote: true, previousActions: true, nextActions: true, agentChanges: true,
    },
  });
  for (const report of reports) {
    const updates: Prisma.MonthlyRoiReportUpdateManyMutationInput = {};
    for (const key of ["snapshot", "caseFacts", "previousActions", "nextActions", "agentChanges"] as const) {
      const value = redact(report[key]);
      if (value !== undefined) updates[key] = value;
    }
    for (const key of ["highlights", "featuredCase", "adjustments", "nextMonth", "limitationsNote"] as const) {
      const value = redact(report[key]);
      if (typeof value === "string") updates[key] = value;
    }
    if (!Object.keys(updates).length) continue;
    await db.monthlyRoiReport.updateMany({ where: { tenantId, id: report.id }, data: updates });
    changed++;
  }
  const versions = await db.monthlyRoiReportVersion.findMany({
    where: { tenantId, report: { tenantId } }, select: { id: true, snapshot: true },
  });
  for (const version of versions) {
    const snapshot = redact(version.snapshot);
    if (snapshot === undefined) continue;
    const contentHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
    await db.monthlyRoiReportVersion.updateMany({ where: { tenantId, id: version.id }, data: { snapshot, contentHash } });
    changed++;
  }
  await db.$queryRaw`SELECT id FROM "MonthlyRoiAiChat" WHERE "tenantId" = ${tenantId} ORDER BY id FOR UPDATE`;
  const chats = await db.monthlyRoiAiChat.findMany({ where: { tenantId }, select: { id: true, messages: true } });
  for (const chat of chats) {
    const messages = redact(chat.messages);
    if (messages !== undefined) await db.monthlyRoiAiChat.updateMany({ where: { tenantId, id: chat.id }, data: { messages } });
  }
  await db.$queryRaw`SELECT id FROM "MonthlyRoiPendency" WHERE "tenantId" = ${tenantId} ORDER BY id FOR UPDATE`;
  const questions = await db.monthlyRoiPendency.findMany({ where: { tenantId }, select: { id: true, answer: true } });
  for (const question of questions) {
    const answer = redact(question.answer);
    if (typeof answer === "string") await db.monthlyRoiPendency.updateMany({ where: { tenantId, id: question.id }, data: { answer } });
  }
  return changed;
}
