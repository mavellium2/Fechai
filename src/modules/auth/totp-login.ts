import { randomUUID } from "node:crypto";
import { decryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import { hashRecoveryCode, matchTotpStep } from "./totp";
import { writeTotpChallenge } from "./totp-challenge";

export type TotpLoginUser = {
  id: string;
  tenantId: string;
  sessionVersion: number;
  totpSecretCiphertext: string | null;
  totpRecoveryHashes: string[];
  tenant: { requireTotp: boolean };
};

/** O segundo fator é escolha de cada pessoa, inclusive do superadmin. Só o Dono pode exigi-lo da própria equipe. */
export function totpRequired(user: TotpLoginUser) {
  return Boolean(user.totpSecretCiphertext) || user.tenant.requireTotp;
}

export async function beginTotpEnrollment(user: TotpLoginUser) {
  await writeTotpChallenge("enrollment", { userId: user.id, tenantId: user.tenantId, sessionVersion: user.sessionVersion });
}

export async function beginGoogleTotpChallenge(user: TotpLoginUser) {
  const nonce = randomUUID();
  const update = await prisma.user.updateMany({
    where: { id: user.id, tenantId: user.tenantId, sessionVersion: user.sessionVersion, active: true, totpSecretCiphertext: user.totpSecretCiphertext },
    data: { totpGoogleChallengeId: nonce },
  });
  if (update.count !== 1) return false;
  await writeTotpChallenge("google", { userId: user.id, tenantId: user.tenantId, sessionVersion: user.sessionVersion }, nonce);
  return true;
}

/** A mesma operação que aceita o código impede seu reuso e consome o desafio OAuth. */
export async function verifyLoginTotp(user: TotpLoginUser, input: string, nonce?: string) {
  if (!user.totpSecretCiphertext) return false;
  const code = input.trim();
  const where = {
    id: user.id, tenantId: user.tenantId, sessionVersion: user.sessionVersion, active: true,
    totpSecretCiphertext: user.totpSecretCiphertext,
    ...(nonce && { totpGoogleChallengeId: nonce }),
  };
  const consumeChallenge = nonce ? { totpGoogleChallengeId: null } : {};
  if (/^\d{6}$/.test(code)) {
    const secret = decryptSecret(user.totpSecretCiphertext);
    if (!secret) return false;
    const step = matchTotpStep(secret, code);
    if (step === null) return false;
    const updated = await prisma.user.updateMany({
      where: { ...where, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { ...consumeChallenge, totpLastStep: step },
    });
    return updated.count === 1;
  }

  const recoveryHash = hashRecoveryCode(code);
  if (!user.totpRecoveryHashes.includes(recoveryHash)) return false;
  const updated = await prisma.user.updateMany({
    where: { ...where, totpRecoveryHashes: { equals: user.totpRecoveryHashes } },
    data: { ...consumeChallenge, totpRecoveryHashes: user.totpRecoveryHashes.filter((hash) => hash !== recoveryHash) },
  });
  return updated.count === 1;
}
