import type { Prisma } from "@prisma/client";
import { notifyAuditFailure } from "./alert";

type IntegrityResult = {
  ok: boolean;
  sealed_count: bigint;
  legacy_count: bigint;
  head_sequence: bigint | null;
  head_hash: string | null;
  invalid_count: bigint;
};

export function parseAuditAnchor(raw: string | undefined) {
  if (raw === undefined) return { sequence: null, hash: null };
  const match = raw.match(/^([1-9][0-9]{0,18}):([a-f0-9]{64})$/);
  if (!match || BigInt(match[1]) > BigInt("9223372036854775807")) return null;
  return { sequence: BigInt(match[1]), hash: match[2] };
}

export async function verifyAuditIntegrity(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  anchor: NonNullable<ReturnType<typeof parseAuditAnchor>>,
) {
  const [result] = await db.$queryRaw<IntegrityResult[]>`
    SELECT * FROM public.verify_audit_integrity(${anchor.sequence}::bigint, ${anchor.hash}::text)
  `;
  if (!result) throw new Error("Verificação de integridade indisponível.");
  if (!result.ok) await notifyAuditFailure("integrity");
  return {
    integra: result.ok,
    selados: result.sealed_count.toString(),
    legados: result.legacy_count.toString(),
    inconsistencias: result.invalid_count.toString(),
    ancora: result.head_sequence !== null && result.head_hash ? `${result.head_sequence}:${result.head_hash}` : null,
  };
}
