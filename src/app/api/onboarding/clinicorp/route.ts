import { NextResponse } from "next/server";
import { z } from "zod";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { isEncryptionConfigured } from "@/lib/crypto";
import { recordAudit } from "@/modules/audit/log";
import { saveClinicorpCredentials, verifyClinicorpCredentials } from "@/modules/scheduling/clinicorp";
import { setCalendarFeature } from "@/modules/scheduling/features";
import { importClinicorp } from "@/modules/onboarding-chat/clinicorp-import";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";

const field = z.string().trim().min(1).max(300);
const schema = z.object({ apiUser: field, apiToken: field, subscriberId: field, businessId: z.string().regex(/^\d+$/).optional() });

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Conta já conectada: lê de novo e preenche o que ainda estiver vazio. */
export async function PUT() {
  if (!chatOnboardingEnabled()) return fail("Indisponível.", 404);

  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("integracoes:gerenciar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }
  const session = await prisma.onboardingSession.findUnique({ where: { tenantId }, select: { id: true } });
  if (!session) return fail("Conversa não encontrada.", 404);
  if (!(await rateLimit("onboarding:clinicorp", tenantId, 10, 600)).allowed) return fail("Muitas tentativas. Espere alguns minutos.", 429);

  const imported = await importClinicorp(tenantId, session.id);
  return imported.ok ? NextResponse.json({ message: imported.message, profile: imported.profile }) : fail(imported.error, 502);
}

/**
 * Conecta o Clinicorp de dentro do onboarding e preenche a ficha. As mesmas
 * regras de /integracoes: só grava credencial que a API aceitou, cifrada.
 */
export async function POST(req: Request) {
  if (!chatOnboardingEnabled()) return fail("Indisponível.", 404);

  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("integracoes:gerenciar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Preencha usuário, token e ID do assinante.");
  const session = await prisma.onboardingSession.findUnique({ where: { tenantId }, select: { id: true } });
  if (!session) return fail("Conversa não encontrada.", 404);
  if (!(await rateLimit("onboarding:clinicorp", tenantId, 10, 600)).allowed) return fail("Muitas tentativas. Espere alguns minutos.", 429);
  if (!isEncryptionConfigured()) return fail("Integração indisponível nesta instalação — falta a chave de criptografia no servidor.", 503);

  const { businessId, ...credentials } = parsed.data;
  const check = await verifyClinicorpCredentials(credentials);
  if (!check.ok) return fail(check.error);

  const chosen = check.businesses.length === 1 ? check.businesses[0]!.id : check.businesses.find((b) => b.id === businessId)?.id;
  // Mais de uma clínica no assinante: a pessoa escolhe antes de gravar.
  if (!chosen) return NextResponse.json({ businesses: check.businesses });

  await saveClinicorpCredentials(tenantId, credentials, { businessId: chosen });
  // Reconexão não troca a clínica em `saveClinicorpCredentials`.
  await prisma.clinicorpIntegration.updateMany({ where: { tenantId }, data: { businessId: chosen } });
  await setCalendarFeature(tenantId, "clinicorp", true);
  await recordAudit({
    event: "integration.saved",
    target: { type: "ClinicorpIntegration", id: tenantId, label: "Clinicorp" },
    after: { businessId: chosen, clinicas: check.businesses.length },
  });

  const imported = await importClinicorp(tenantId, session.id);
  return imported.ok ? NextResponse.json({ message: imported.message, profile: imported.profile }) : fail(imported.error, 502);
}
