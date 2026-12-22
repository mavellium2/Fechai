import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import type { Member } from "@/lib/session";
import { needsPersonal, nextClinicQuestion, personalSchema, signupJob } from "./progressive-profile";

export async function profilePrompt(member: Member, now = Date.now()) {
  if (member.impersonating || !hasPermission(member, "perfil:responder")) return null;
  const { tenantId, userId } = member;
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, active: true, usesProduct: true, mustChangePassword: false, tenant: { status: "active" } },
    select: { workProfile: true, jobFunction: true },
  });
  if (!user) return null;
  if (needsPersonal(user.workProfile, now)) {
    return { prompt: { kind: "personal" as const, knownJob: signupJob(user.jobFunction) }, previous: user.workProfile };
  }
  if (!hasPermission(member, "conta:gerenciar") || !personalSchema.safeParse(user.workProfile).success) return null;
  const nextAt = (user.workProfile as { nextAt?: number }).nextAt;
  if (nextAt && nextAt > now) return null;
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      businessSegment: true, signupAnswers: true, clinicSurvey: true,
      profile: { select: { niche: true, specialties: true, professionalCount: true, attendantCount: true, context: true } },
    },
  });
  if (!tenant) return null;
  const question = nextClinicQuestion(tenant, now);
  return question ? { prompt: { kind: "clinic" as const, question }, previous: tenant.clinicSurvey } : null;
}

export type ProfilePrompt = NonNullable<Awaited<ReturnType<typeof profilePrompt>>>["prompt"];
