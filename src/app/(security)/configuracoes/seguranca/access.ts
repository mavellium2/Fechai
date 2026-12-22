import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requirePagePermission, requirePermission, requireSuperadmin } from "@/lib/session";
import { readTotpChallenge } from "@/modules/auth/totp-challenge";

export async function securityActor(entry: "page" | "action") {
  const session = await auth();
  if (session?.user) {
    const { user } = session.user.role === "SUPERADMIN"
      ? await requireSuperadmin()
      : (await (entry === "page" ? requirePagePermission("seguranca:propria") : requirePermission("seguranca:propria"))).session;
    return { userId: user.id, tenantId: user.tenantId, sessionVersion: user.sessionVersion ?? 0, enrollment: false };
  }

  const enrollment = await readTotpChallenge("enrollment");
  if (!enrollment) redirect("/login");
  const { userId, tenantId, sessionVersion } = enrollment;
  return { userId, tenantId, sessionVersion, enrollment: true };
}

export type SecurityActor = Awaited<ReturnType<typeof securityActor>>;

export async function readSecurityProfile({ userId, tenantId, sessionVersion, enrollment }: SecurityActor) {
  const user = await prisma.user.findFirst({
    where: {
      id: userId, tenantId, sessionVersion, active: true, tenant: { status: "active" },
      ...(enrollment && { totpSecretCiphertext: null, OR: [{ role: "SUPERADMIN" }, { tenant: { requireTotp: true } }] }),
    },
    select: {
      id: true, email: true, role: true, teamRole: true, extraPermissions: true,
      totpSecretCiphertext: true, totpLastStep: true, tenant: { select: { requireTotp: true } },
    },
  });
  if (!user) redirect(enrollment ? "/login?error=totp_unavailable" : "/login");
  return user;
}
