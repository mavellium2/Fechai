import type { PlanKey, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { planOf } from "@/modules/billing/plans";

// Ações padrão criadas para todo tenant novo (toggle off por padrão).
export const DEFAULT_ACTION_KEYS = [
  "register_lead",
  "mark_hot_lead",
  "schedule_meeting",
  "follow_up",
  "handoff_human",
] as const;

type CreateTenantWithOwnerInput = {
  tenantName: string;
  email: string;
  passwordHash: string;
  /** Quem criou a conta. Ausente na criação pelo admin. */
  owner?: { name: string; jobFunction: string; jobFunctionOther?: string };
  /** Aceites do /cadastro público. Presente = e-mail ainda por confirmar. */
  signup?: { termsVersion: string; whatsappOptIn: boolean };
  planKey?: PlanKey;
  role?: "OWNER" | "SUPERADMIN";
  /**
   * A pessoa vai usar o agente, ou entrou só para o programa de afiliados?
   * Default `true`: toda origem que não pergunta (admin, seed) é de cliente.
   * `false` deixa o painel enxuto — ver `modules/affiliates/roles.ts`.
   */
  usesProduct?: boolean;
  /** Respostas do /cadastro sobre o negócio (`modules/signup/questions.ts`). */
  answers?: Prisma.InputJsonObject;
  /** O que essas respostas preenchem na ficha do cliente. */
  profile?: Prisma.TenantProfileCreateWithoutTenantInput;
  /**
   * Qualificação do lead — vem do /cadastro público (`/api/register`). Ausente
   * na criação pelo admin (/admin/clientes), que não passa pelo formulário.
   */
  lead?: {
    phone?: string;
    city?: string;
    state?: string;
    businessSegment?: string;
    /** Texto livre — só quando `businessSegment` é "outro". */
    businessSegmentOther?: string;
    referralSource?: string;
    /** Texto livre — só quando `referralSource` é "outro". */
    referralSourceOther?: string;
  };
};

// Provisiona um tenant + usuário dono + configs base, tudo numa transação.
// Usado tanto pelo fluxo grátis quanto pelo webhook do Stripe (fluxo pago).
export async function createTenantWithOwner(input: CreateTenantWithOwnerInput) {
  const {
    tenantName,
    email,
    passwordHash,
    planKey = "FREE",
    role = "OWNER",
    lead,
    owner,
    signup,
    answers,
    profile,
    usesProduct = true,
  } = input;

  // Planos de teste (só o FREE hoje) nascem com a data de fim; nos pagos fica
  // null — a assinatura é que mantém a conta viva. A duração vem do plano,
  // não de uma constante aqui, para não haver dois lugares dizendo "7 dias".
  const trialDays = planOf(planKey).trialDays;
  const trialEndsAt = trialDays ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null;

  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const tenant = await tx.tenant.create({
      data: {
        name: tenantName,
        planKey,
        trialEndsAt,
        city: lead?.city,
        state: lead?.state,
        signupAnswers: answers,
        profile: profile ? { create: profile } : undefined,
        businessSegment: lead?.businessSegment,
        businessSegmentOther: lead?.businessSegmentOther,
        referralSource: lead?.referralSource,
        referralSourceOther: lead?.referralSourceOther,
        whatsappInstances: { create: { provider: "evolution", status: "disconnected" } },
      },
    });

    // Primeiro agente da conta (principal). As ações padrão penduram nele, não
    // mais no tenant — o escopo virou por agente.
    await tx.agent.create({
      data: {
        tenantId: tenant.id,
        name: tenantName,
        isPrimary: true,
        actions: {
          create: DEFAULT_ACTION_KEYS.map((key) => ({ tenantId: tenant.id, key, enabled: false })),
        },
      },
    });

    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        name: owner?.name,
        jobFunction: owner?.jobFunction,
        jobFunctionOther: owner?.jobFunctionOther,
        ...(signup && {
          termsAcceptedAt: new Date(),
          termsVersion: signup.termsVersion,
          whatsappOptInAt: signup.whatsappOptIn ? new Date() : null,
          emailVerificationPending: true,
        }),
        role,
        // Quem cria a conta é o Dono (SEG-03). Explícito: o padrão do schema
        // não pode ser quem decide o papel de um login novo.
        teamRole: "OWNER",
        tenantId: tenant.id,
        usesProduct,
        phone: lead?.phone,
      },
    });

    return { tenant, user };
  });
}
