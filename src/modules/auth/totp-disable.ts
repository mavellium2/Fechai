import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { hashRecoveryCode, matchTotpStep } from "./totp";

type TotpOwner = {
  userId: string;
  tenantId: string;
  sessionVersion: number;
  totpSecretCiphertext: string | null;
  totpLastStep: number | null;
  totpRecoveryHashes: string[];
};

export type DisableTotpResult = "disabled" | "invalid" | "unreadable" | "conflict";

/** Confere o código e devolve o filtro que impede seu reuso na gravação. */
function proveFactor(user: TotpOwner, ciphertext: string, input: string) {
  const code = input.trim();
  if (/^\d{6}$/.test(code)) {
    const secret = decryptSecret(ciphertext);
    if (!secret) return "unreadable" as const;
    const step = matchTotpStep(secret, code);
    if (step === null || (user.totpLastStep !== null && step <= user.totpLastStep)) return "invalid" as const;
    return { OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] };
  }
  // Quem perdeu o celular entra com um código de recuperação e desativa com outro.
  if (!user.totpRecoveryHashes.includes(hashRecoveryCode(code))) return "invalid" as const;
  return { totpRecoveryHashes: { equals: user.totpRecoveryHashes } };
}

/** Desativa o segundo fator e encerra as sessões abertas da pessoa. */
export async function disableTotp(user: TotpOwner, input: string): Promise<DisableTotpResult> {
  const ciphertext = user.totpSecretCiphertext;
  if (!ciphertext) return "conflict";
  const proof = proveFactor(user, ciphertext, input);
  if (typeof proof === "string") return proof;

  // Serializable: a desativação não pode cruzar com o Dono passando a exigir o fator.
  const disabled = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: {
        id: user.userId, tenantId: user.tenantId, sessionVersion: user.sessionVersion, active: true,
        totpSecretCiphertext: ciphertext, tenant: { status: "active", requireTotp: false },
        ...proof,
      },
      data: {
        totpSecretCiphertext: null, totpLastStep: null, totpRecoveryHashes: [], totpGoogleChallengeId: null,
        sessionVersion: { increment: 1 },
      },
    });
    return updated.count === 1;
  }, { isolationLevel: "Serializable" }).catch(() => {
    logProtectedFailure("[auth] não foi possível desativar a verificação em duas etapas");
    return false;
  });
  return disabled ? "disabled" : "conflict";
}
