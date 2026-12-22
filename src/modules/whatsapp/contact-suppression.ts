import { createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { canonicalPhone } from "./contact-phone";

type Database = Pick<Prisma.TransactionClient, "whatsappBlockedNumber">;
const PREFIX = "lgpd:v1:";
const KEY_CHECK = PREFIX + "key";
export const manualBlockFilter = { NOT: { phone: { startsWith: "lgpd:" } } } as const;

export class SuppressedContactError extends Error {}

function suppressionKey() {
  const key = process.env.LGPD_SUPPRESSION_KEY?.trim();
  if (!key || key.length < 32) throw new Error("Chave de supressão indisponível.");
  return key;
}

export function assertSuppressionConfigured(): void {
  suppressionKey();
}

function digest(tenantId: string, canonical: string) {
  return createHmac("sha256", suppressionKey())
    .update(JSON.stringify(["contact-suppression-v1", tenantId, canonical]))
    .digest("hex");
}

function verifyKey(tenantId: string, label: string | null) {
  if (label !== digest(tenantId, KEY_CHECK)) throw new Error("Confira a chave de supressão da conta.");
}

/** A marca por conta detecta troca ou perda da chave, inclusive após um restore. */
export async function isContactSuppressed(db: Database, tenantId: string, phone: string): Promise<boolean> {
  const canonical = canonicalPhone(phone);
  if (!canonical) return false;
  const marker = await db.whatsappBlockedNumber.findUnique({
    where: { tenantId_phone: { tenantId, phone: KEY_CHECK } }, select: { label: true },
  });
  if (!marker) return false;
  verifyKey(tenantId, marker.label);
  const hit = await db.whatsappBlockedNumber.findUnique({
    where: { tenantId_phone: { tenantId, phone: PREFIX + digest(tenantId, canonical) } }, select: { id: true },
  });
  return Boolean(hit);
}

/** Use dentro da mesma transação da eliminação, com a trava do contato. */
export async function preserveContactSuppression(db: Database, tenantId: string, phone: string, requested: boolean) {
  const canonical = canonicalPhone(phone);
  if (!tenantId || !canonical) throw new Error("Identificação do contato insuficiente.");
  const removed = await db.whatsappBlockedNumber.deleteMany({ where: { tenantId, phone: canonical } });
  if (!requested && !removed.count) return isContactSuppressed(db, tenantId, phone);
  const marker = await db.whatsappBlockedNumber.upsert({
    where: { tenantId_phone: { tenantId, phone: KEY_CHECK } },
    create: { tenantId, phone: KEY_CHECK, label: digest(tenantId, KEY_CHECK) },
    update: {}, select: { label: true },
  });
  verifyKey(tenantId, marker.label);
  const token = PREFIX + digest(tenantId, canonical);
  await db.whatsappBlockedNumber.upsert({
    where: { tenantId_phone: { tenantId, phone: token } },
    create: { tenantId, phone: token }, update: {}, select: { id: true },
  });
  return true;
}

/** Mesmo filtro para disparos, retomadas e importação do histórico. */
export async function blockedCanonicalPhones(db: Database, tenantId: string, phones: string[]) {
  const canonical = [...new Set(phones.map(canonicalPhone).filter(Boolean))];
  const blocked = new Set<string>();
  if (!canonical.length) return blocked;
  const byDigest = new Map<string, string>();
  if (process.env.LGPD_SUPPRESSION_KEY?.trim()) {
    for (const phone of canonical) byDigest.set(PREFIX + digest(tenantId, phone), phone);
  }
  const rows = await db.whatsappBlockedNumber.findMany({
    where: { tenantId, phone: { in: [KEY_CHECK, ...canonical, ...byDigest.keys()] } },
    select: { phone: true, label: true },
  });
  for (const row of rows) {
    if (row.phone === KEY_CHECK) verifyKey(tenantId, row.label);
    else blocked.add(byDigest.get(row.phone) ?? row.phone);
  }
  return blocked;
}
