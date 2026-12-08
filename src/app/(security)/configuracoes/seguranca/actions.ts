"use server";

import { z } from "zod";
import { renderSVG } from "uqr";
import { decryptSecret, encryptSecret, isEncryptionConfigured } from "@/lib/crypto";
import { clearLoginFailures, formatRetryAfter, peekLoginBlock, registerLoginFailure } from "@/lib/login-throttle";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { requirePermission } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import { requestContext } from "@/modules/auth/attempts";
import { isIpBlocked } from "@/modules/auth/ip-block";
import { forgetSessionState } from "@/modules/auth/session-state";
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, matchTotpStep, totpUri } from "@/modules/auth/totp";
import { readSecurityProfile, securityActor } from "./access";

const PROVISION_TTL_MS = 5 * 60_000;
const provisionSchema = z.object({
  purpose: z.literal("totp-provisioning"),
  userId: z.string(),
  tenantId: z.string(),
  sessionVersion: z.number().int(),
  enrollment: z.boolean(),
  expiresAt: z.number().int(),
  secret: z.string().regex(/^[A-Z2-7]{32}$/),
});
const codeSchema = z.string().trim().regex(/^\d{6}$/);

const INVALID_CODE = "Digite um código atual de seis dígitos do aplicativo autenticador.";
const TRY_AGAIN = "A configuração mudou. Atualize a página e tente de novo.";
const EXPIRED_SETUP = "O código QR expirou. Gere outro para retomar a configuração.";

type Failure = { ok: false; error: string };
type SetupResult = { ok: true; qr: string; secret: string; ticket: string } | Failure;
type ActivationResult = { ok: true; recoveryCodes: string[] } | Failure;
type DeactivationResult = { ok: true } | Failure;
type PolicyResult = { ok: true; required: boolean } | Failure;

async function checkFactorThrottle(email: string) {
  const { ip } = await requestContext();
  if (await isIpBlocked(ip)) {
    return { ip, error: "Este acesso está bloqueado. Fale com o suporte para revisar o bloqueio." };
  }
  const block = await peekLoginBlock(email, ip);
  return { ip, error: block.blocked ? `Tente de novo em ${formatRetryAfter(block.retryAfterSeconds)}.` : null };
}

function parseProvisionTicket(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length > 2_048) return null;
  const payload = decryptSecret(value);
  if (!payload) return null;
  try {
    const parsed = provisionSchema.safeParse(JSON.parse(payload));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function beginTotpSetup(): Promise<SetupResult> {
  const actor = await securityActor("action");
  const profile = await readSecurityProfile(actor);
  if (profile.totpSecretCiphertext) return { ok: false, error: "A verificação em duas etapas já está ativa." };
  if (!isEncryptionConfigured()) {
    return { ok: false, error: "A configuração está temporariamente indisponível. Fale com o suporte." };
  }

  const secret = generateTotpSecret();
  const expiresAt = Date.now() + PROVISION_TTL_MS;
  const ticket = encryptSecret(JSON.stringify({ ...actor, purpose: "totp-provisioning", expiresAt, secret }));
  const svg = renderSVG(totpUri(secret, profile.email), { border: 4 });
  return { ok: true, secret, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, ticket };
}

export async function activateTotp(_previous: ActivationResult | null, form: FormData): Promise<ActivationResult> {
  const actor = await securityActor("action");
  const profile = await readSecurityProfile(actor);
  if (profile.totpSecretCiphertext) return { ok: false, error: TRY_AGAIN };

  const provision = parseProvisionTicket(form.get("ticket"));
  if (!provision || provision.expiresAt <= Date.now()
    || provision.userId !== actor.userId || provision.tenantId !== actor.tenantId
    || provision.sessionVersion !== actor.sessionVersion || provision.enrollment !== actor.enrollment) {
    return { ok: false, error: EXPIRED_SETUP };
  }

  const code = codeSchema.safeParse(form.get("code"));
  const { ip, error } = await checkFactorThrottle(profile.email);
  if (error) return { ok: false, error };
  const step = code.success ? matchTotpStep(provision.secret, code.data) : null;
  if (step === null) {
    await registerLoginFailure(profile.email, ip);
    return { ok: false, error: INVALID_CODE };
  }

  const recoveryCodes = generateRecoveryCodes();
  const updated = await prisma.user.updateMany({
    where: {
      id: actor.userId, tenantId: actor.tenantId, sessionVersion: actor.sessionVersion,
      active: true, totpSecretCiphertext: null, tenant: { status: "active" },
      ...(actor.enrollment && { OR: [{ role: "SUPERADMIN" }, { tenant: { requireTotp: true } }] }),
    },
    data: {
      totpSecretCiphertext: encryptSecret(provision.secret),
      totpLastStep: step,
      totpRecoveryHashes: recoveryCodes.map(hashRecoveryCode),
      sessionVersion: { increment: 1 },
    },
  });
  if (updated.count !== 1) return { ok: false, error: TRY_AGAIN };

  // Não modifica cookies nem revalida a rota. Os códigos são entregues na
  // resposta desta ação, pois a credencial usada para abrir a tela já venceu.
  await forgetSessionState(actor.userId);
  await clearLoginFailures(profile.email, ip);
  await recordAudit({
    event: "auth.totp_enabled", tenantId: actor.tenantId,
    actor: { id: actor.userId, email: profile.email, role: profile.role },
    target: { type: "User", id: actor.userId },
  });
  return { ok: true, recoveryCodes };
}

export async function deactivateTotp(_previous: DeactivationResult | null, form: FormData): Promise<DeactivationResult> {
  const { session, tenantId } = await requirePermission("seguranca:propria");
  const actor = { userId: session.user.id, tenantId, sessionVersion: session.user.sessionVersion ?? 0, enrollment: false };
  const profile = await readSecurityProfile(actor);
  if (profile.tenant.requireTotp) return { ok: false, error: "A verificação em duas etapas é obrigatória para sua equipe." };
  const encrypted = profile.totpSecretCiphertext;
  if (!encrypted) return { ok: false, error: TRY_AGAIN };
  const secret = decryptSecret(encrypted);
  if (!secret) return { ok: false, error: "Não foi possível conferir o autenticador. Fale com o suporte." };

  const code = codeSchema.safeParse(form.get("code"));
  const { ip, error } = await checkFactorThrottle(profile.email);
  if (error) return { ok: false, error };
  const step = code.success ? matchTotpStep(secret, code.data) : null;
  if (step === null || (profile.totpLastStep !== null && step <= profile.totpLastStep)) {
    await registerLoginFailure(profile.email, ip);
    return { ok: false, error: "Aguarde um novo código do aplicativo autenticador e tente de novo." };
  }

  const deactivated = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: {
        id: actor.userId, tenantId, sessionVersion: actor.sessionVersion, active: true, role: "OWNER",
        totpSecretCiphertext: encrypted, tenant: { status: "active", requireTotp: false },
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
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
  if (!deactivated) return { ok: false, error: TRY_AGAIN };

  await forgetSessionState(actor.userId);
  await clearLoginFailures(profile.email, ip);
  await recordAudit({
    event: "auth.totp_disabled", tenantId,
    actor: { id: actor.userId, email: profile.email, role: profile.role },
    target: { type: "User", id: actor.userId },
  });
  return { ok: true };
}

export async function setOrganizationTotp(_previous: PolicyResult | null, form: FormData): Promise<PolicyResult> {
  const { session, tenantId, member } = await requirePermission("conta:gerenciar");
  const desired = form.get("required");
  if (desired !== "true" && desired !== "false") return { ok: false, error: "Escolha uma opção de verificação para a equipe." };
  const required = desired === "true";
  const sessionVersion = session.user.sessionVersion ?? 0;
  const profile = await readSecurityProfile({ userId: member.userId, tenantId, sessionVersion, enrollment: false });
  if (!profile.totpSecretCiphertext) return { ok: false, error: "Ative a sua verificação em duas etapas antes de mudar a regra da equipe." };
  if (profile.tenant.requireTotp === required) return { ok: true, required };

  const membersToRefresh = await prisma.$transaction(async (tx) => {
    const updated = await tx.tenant.updateMany({
      where: {
        id: tenantId, status: "active", requireTotp: !required,
        users: { some: {
          id: member.userId, tenantId, active: true, role: "OWNER", teamRole: "OWNER",
          sessionVersion, totpSecretCiphertext: profile.totpSecretCiphertext,
        } },
      },
      data: { requireTotp: required },
    });
    if (updated.count !== 1) return null;
    if (!required) return [];

    const pending = { tenantId, role: "OWNER" as const, active: true, totpSecretCiphertext: null };
    const users = await tx.user.findMany({ where: pending, select: { id: true } });
    await tx.user.updateMany({ where: pending, data: { sessionVersion: { increment: 1 } } });
    return users;
  }, { isolationLevel: "Serializable" }).catch(() => {
    logProtectedFailure("[auth] não foi possível salvar a regra de verificação em duas etapas");
    return null;
  });
  if (!membersToRefresh) return { ok: false, error: TRY_AGAIN };

  // Evita saturar o Redis de uma única vez em contas com equipes grandes.
  for (let index = 0; index < membersToRefresh.length; index += 25) {
    await Promise.all(membersToRefresh.slice(index, index + 25).map(({ id }) => forgetSessionState(id)));
  }
  await recordAudit({
    event: "tenant.totp_policy_changed", tenantId,
    actor: { id: member.userId, email: profile.email, role: profile.role },
    target: { type: "Tenant", id: tenantId }, after: { required },
  });
  return { ok: true, required };
}
