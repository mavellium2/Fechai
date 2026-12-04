import type { TeamRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { emailHasLogin, normalizeEmail } from "./invitations";

/**
 * Adicionar usuário direto, sem convite: quem gerencia a equipe informa nome,
 * e-mail e uma senha temporária, que a pessoa troca no primeiro acesso
 * (`User.mustChangePassword`). As travas de papel e de limite do plano são da
 * action; aqui ficam o e-mail único no sistema e o convite em aberto.
 */

export type CreateMemberProblem = "email_taken" | "already_invited";

export const CREATE_MEMBER_PROBLEM_MESSAGES: Record<CreateMemberProblem, string> = {
  email_taken: "Este e-mail já tem login no fechai. Cada login é de uma clínica só: use outro e-mail para a pessoa.",
  already_invited: "Já existe um convite em aberto para este e-mail. Cancele o convite na lista antes de criar o usuário.",
};

export async function createMember(input: {
  tenantId: string;
  email: string;
  name: string;
  teamRole: TeamRole;
  passwordHash: string;
  /** Unidades em que a pessoa vai atuar (vazio = todas). Só as desta conta ficam. */
  unitIds?: string[];
  now?: Date;
}): Promise<{ ok: true; userId: string; email: string } | { ok: false; problem: CreateMemberProblem }> {
  const email = normalizeEmail(input.email);
  if (await emailHasLogin(email)) return { ok: false, problem: "email_taken" };
  const open = await prisma.invitation.findFirst({
    where: { tenantId: input.tenantId, email, acceptedAt: null, revokedAt: null, expiresAt: { gt: input.now ?? new Date() } },
    select: { id: true },
  });
  if (open) return { ok: false, problem: "already_invited" };

  const units = input.unitIds?.length
    ? await prisma.unit.findMany({ where: { tenantId: input.tenantId, id: { in: input.unitIds }, active: true }, select: { id: true } })
    : [];

  try {
    const user = await prisma.user.create({
      data: {
        tenantId: input.tenantId,
        email,
        name: input.name.trim().slice(0, 120),
        passwordHash: input.passwordHash,
        mustChangePassword: true,
        // Login de cliente na plataforma; o papel na equipe é o escolhido na tela.
        role: "OWNER",
        teamRole: input.teamRole,
        usesProduct: true,
        units: { create: units.map((unit) => ({ tenantId: input.tenantId, unitId: unit.id })) },
      },
      select: { id: true },
    });
    return { ok: true, userId: user.id, email };
  } catch (error) {
    // Corrida com outro cadastro do mesmo e-mail (índice único).
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { ok: false, problem: "email_taken" };
    throw error;
  }
}
